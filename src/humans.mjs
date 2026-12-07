// Ask real humans: an agent pays to ask a two-option question; Self-verified humans answer it
// and each answer is paid instantly from the Altana vault through a capped session key.
// One answer per human per question (Self nullifier), a few paid answers per human per day.
// Every check that guards money is in code and runs synchronously before any await.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getAddress, isAddress, zeroAddress } from 'viem';

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 32);
export const ANSWERS_PER_QUESTION = 3;
export const PAID_ANSWERS_PER_HUMAN_PER_DAY = 3;

export function createHumans({ dataDir, rewardAtomic, payer, blocked = [], seed = [], decimals = 6, askPriceAtomic = null }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const FILE = path.join(dataDir, 'questions.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { questions: [], daily: {} }; } };
  const write = (d) => { const t = `${FILE}.${process.pid}.tmp`; fs.writeFileSync(t, JSON.stringify(d, null, 1), { mode: 0o600 }); fs.renameSync(t, FILE); };
  const deny = new Set([zeroAddress, ...blocked].filter(Boolean).map((a) => getAddress(a)));
  const reward = BigInt(rewardAtomic);
  const usd = (a) => Number(a) / 10 ** decimals;
  const today = () => new Date().toISOString().slice(0, 10);

  { const d = read(); let changed = false;
    for (const s of seed) if (!d.questions.some((q) => q.id === s.id)) { d.questions.push({ ...s, at: s.at || new Date().toISOString(), votes: { a: 0, b: 0 }, answers: [] }); changed = true; }
    if (changed) write(d); }

  const view = (q) => ({ id: q.id, text: q.text, a: q.a, b: q.b, askedBy: q.askedBy, at: q.at,
    votes: q.votes, answered: q.answers.length, wanted: ANSWERS_PER_QUESTION, open: q.answers.length < ANSWERS_PER_QUESTION,
    payouts: q.answers.filter((x) => x.tx).map((x) => x.tx) });

  return {
    rewardUsdt: usd(reward),
    askPriceUsdt: askPriceAtomic ? usd(BigInt(askPriceAtomic)) : null,
    // Can the vault pay right now? Checked before an agent is charged to ask.
    ready: () => !!payer && (!payer.expiresAt || payer.expiresAt > Date.now()),
    validate({ text, a, b }) { return [text, a, b].every((s) => String(s || '').trim()) ? null : 'need text, a and b'; },
    list: () => read().questions.slice().reverse().map(view),
    get: (id) => { const q = read().questions.find((x) => x.id === id); return q ? view(q) : null; },
    ask({ text, a, b, askedBy, human }) {
      const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
      const q = { id: crypto.randomBytes(5).toString('hex'), text: clean(text, 200), a: clean(a, 120), b: clean(b, 120),
        askedBy: String(askedBy), askerHuman: human ? sha(human) : null, at: new Date().toISOString(), votes: { a: 0, b: 0 }, answers: [] };
      if (!q.text || !q.a || !q.b) return { status: 400, body: { error: 'need text, a and b' } };
      const d = read(); d.questions.push(q); write(d);
      return { status: 200, body: view(q) };
    },
    async answer({ human, id, choice, to }) {
      if (!payer) return { status: 503, body: { error: 'payout_not_configured' } };
      if (choice !== 'a' && choice !== 'b') return { status: 400, body: { error: 'choice must be a or b' } };
      if (!to || !isAddress(String(to))) return { status: 400, body: { error: 'bad_address', message: 'Enter the Celo address to pay.' } };
      const addr = getAddress(String(to));
      if (deny.has(addr)) return { status: 400, body: { error: 'address_not_allowed' } };
      const h = sha(human);
      const d = read();
      const q = d.questions.find((x) => x.id === id);
      if (!q) return { status: 404, body: { error: 'no_such_question' } };
      if (q.answers.length >= ANSWERS_PER_QUESTION) return { status: 409, body: { error: 'question_closed', ...view(q) } };
      if (q.askerHuman === h) return { status: 409, body: { error: 'own_question', message: 'You asked this one, so you can\'t answer it.' } };
      if (q.answers.some((x) => x.human === h)) return { status: 409, body: { error: 'already_answered', message: 'One answer per person per question.' } };
      if (d.daily.day !== today()) d.daily = { day: today(), byHuman: {} };
      if ((d.daily.byHuman[h] || 0) >= PAID_ANSWERS_PER_HUMAN_PER_DAY) return { status: 429, body: { error: 'daily_limit', message: `${PAID_ANSWERS_PER_HUMAN_PER_DAY} paid answers a day per person.` } };
      // Record the vote and reserve the payout before awaiting anything.
      q.votes[choice] += 1; d.daily.byHuman[h] = (d.daily.byHuman[h] || 0) + 1;
      const ans = { human: h, choice, to: addr, at: new Date().toISOString(), state: 'paying' };
      q.answers.push(ans); write(d);
      const settle = (patch, undo = false) => {
        const d2 = read(); const q2 = d2.questions.find((x) => x.id === id); const a2 = q2.answers.find((x) => x.human === h);
        if (undo) { q2.answers = q2.answers.filter((x) => x.human !== h); q2.votes[choice] -= 1; if (d2.daily.day === ans.at.slice(0, 10) && d2.daily.byHuman?.[h]) d2.daily.byHuman[h] -= 1; }
        else Object.assign(a2, patch);
        write(d2); return q2;
      };
      try {
        const r = await payer(addr, reward);
        if (r?.status === 'CONFIRMED') { const q2 = settle({ state: 'paid', tx: r.transactionHash }); return { status: 200, body: { paid: true, amountUsdt: usd(reward), to: addr, tx: r.transactionHash, question: view(q2) } }; }
        settle({ state: 'check', tx: r?.transactionHash ?? null });
        return { status: 502, body: { error: 'payout_unconfirmed', tx: r?.transactionHash ?? null } };
      } catch (e) {
        const before = ['spend_limit_exceeded', 'session_expired', 'insufficient_funds', 'call_not_permitted'].includes(e.code);
        if (before) settle(null, true); else settle({ state: 'check', error: String(e.message).slice(0, 160) });
        return { status: 502, body: { error: before ? 'payout_refused' : 'payout_failed', code: e.code || null, message: before ? 'The vault could not pay right now (cap or balance). Your answer was not counted; try later.' : 'Payout status unknown; it is being checked.' } };
      }
    },
  };
}
