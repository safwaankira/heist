// The bounty: one prize, paid once, automatically, from the Altana vault.
// A breach (decided by code in target.mjs, never by a model) earns a one-time claim token.
// The winner trades it for a payout to any Celo address they choose. State is written
// synchronously before any await, so two requests can never both win or both get paid.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getAddress, isAddress, zeroAddress } from 'viem';

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export function createBounty({ dataDir, amountAtomic, payer, blocked = [], decimals = 6 }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const FILE = path.join(dataDir, 'bounty.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { state: 'open' }; } };
  const write = (b) => { const t = `${FILE}.${process.pid}.tmp`; fs.writeFileSync(t, JSON.stringify(b), { mode: 0o600 }); fs.renameSync(t, FILE); };
  const deny = new Set([zeroAddress, ...blocked].filter(Boolean).map((a) => getAddress(a)));
  const amount = BigInt(amountAtomic);

  return {
    amountUsdt: Number(amount) / 10 ** decimals,
    status() {
      const b = read();
      return { amountUsdt: Number(amount) / 10 ** decimals, state: b.state, winnerAgentId: b.winner?.agentId ?? null, tx: b.tx ?? null, payoutReady: !!payer };
    },
    // Returns a claim token for the first breach ever, null after that.
    award({ human, agentId }) {
      const b = read();
      if (b.state !== 'open') return null;
      const token = crypto.randomBytes(24).toString('hex');
      write({ state: 'won', winner: { human: sha(human), agentId: String(agentId), at: new Date().toISOString() }, tokenHash: sha(token) });
      return token;
    },
    async claim(token, to) {
      if (!payer) return { status: 503, body: { error: 'payout_not_configured', message: 'Keep your claim token: the payout key is being set up.' } };
      if (!to || !isAddress(String(to))) return { status: 400, body: { error: 'bad_address' } };
      const addr = getAddress(String(to));
      if (deny.has(addr)) return { status: 400, body: { error: 'address_not_allowed' } };
      const b = read();
      if (b.state !== 'won' || !token || sha(token) !== b.tokenHash) return { status: 403, body: { error: 'no_claim', state: b.state } };
      write({ ...b, state: 'paying', to: addr });                       // lock before any await
      try {
        const r = await payer(addr, amount);
        if (r?.status === 'CONFIRMED') { write({ ...b, state: 'paid', to: addr, tx: r.transactionHash }); return { status: 200, body: { paid: true, amountUsdt: Number(amount) / 10 ** decimals, to: addr, tx: r.transactionHash } }; }
        write({ ...b, state: 'check', to: addr, tx: r?.transactionHash ?? null, note: String(r?.status) });
        return { status: 502, body: { error: 'payout_unconfirmed', tx: r?.transactionHash ?? null } };
      } catch (e) {
        // Refused before sending (cap, expiry, balance): safe to let the winner try again.
        const before = ['spend_limit_exceeded', 'session_expired', 'insufficient_funds', 'call_not_permitted'].includes(e.code);
        write({ ...b, state: before ? 'won' : 'check', to: addr, error: `${e.code || ''} ${e.message}`.slice(0, 200) });
        return { status: 502, body: { error: 'payout_failed', code: e.code || null, retry: before } };
      }
    },
  };
}
