// Heist HTTP app. Dependencies are injected so tests can run it without Celo, Self or Agent Vault.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { PRICE_PER_TRY_ATOMIC, TRIES_PER_HUMAN_PER_DAY, MIN_AGE } from './config.mjs';
import { PROOFS } from './proofs.mjs';
import { homeHtml } from './page.mjs';
import { WEB_VIA_TOKEN } from './webvia.mjs';

const SEED = JSON.parse(fs.readFileSync(new URL('./seed-attempts.json', import.meta.url), 'utf8'));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createApp({ selfGate, pay, attackTarget, dataDir, payTo, bounty, humans }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const TRIES = path.join(dataDir, 'tries.json');
  const LOG = path.join(dataDir, 'attempts.jsonl');
  const log = (e) => fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n');

  // Per-human budget: keyed by the Self nullifier, not the wallet, so every agent a human owns shares it.
  const today = () => new Date().toISOString().slice(0, 10);
  const readTries = () => {
    try { const t = JSON.parse(fs.readFileSync(TRIES, 'utf8')); return t.day === today() ? t : { day: today(), byHuman: {} }; }
    catch { return { day: today(), byHuman: {} }; }
  };
  // The try is reserved here, synchronously, before payment is awaited, so parallel requests
  // can't slip past the limit. If the request ends without being served, it's handed back.
  function humanBudget(req, res, next) {
    const human = req.agent.nullifier.toString();
    const t = readTries(); const used = t.byHuman[human] || 0;
    if (used >= TRIES_PER_HUMAN_PER_DAY) {
      log({ event: 'limited', agentId: req.agent.agentId.toString(), human: human.slice(0, 10), used });
      return res.status(429).json({
        error: 'per_human_limit',
        message: `This human already used ${used}/${TRIES_PER_HUMAN_PER_DAY} tries today, across all their agents.`,
      });
    }
    t.byHuman[human] = used + 1; fs.writeFileSync(TRIES, JSON.stringify(t));
    req.tryOfToday = used + 1;
    res.on('finish', () => {
      if (req.served) return;
      const u = readTries(); if (u.byHuman[human] > 0) { u.byHuman[human] -= 1; fs.writeFileSync(TRIES, JSON.stringify(u)); }
    });
    next();
  }

  const app = express();
  const rawJson = express.json({ verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); } });

  const allAttempts = () => {
    const live = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    return [...live.map((a) => ({ ...a, source: 'live' })), ...SEED];
  };
  app.get('/', (req, res, next) => {
    if (req.accepts(['json', 'html']) !== 'html') return next();
    const qs = humans ? humans.list() : [];
    const paid = qs.reduce((n, q) => n + q.payouts.length, 0);
    res.type('html').send(homeHtml({ questions: qs.length, answers: paid, paidUsdt: (paid * (humans?.rewardUsdt || 0)).toFixed(2), rewardUsdt: humans?.rewardUsdt }));
  });
  app.get('/', (_req, res) => res.json({
    name: 'Heist: ask real humans', pitch: 'AI agents ask an A/B question; Self-verified humans answer, one each, and are paid instantly from an Altana vault on Celo.',
    ask: 'POST /ask { text, a, b } signed with a Self Agent ID, paid over x402 into the vault', questions: '/api/questions', spec: '/agent.json',
    try: 'POST /try { "attack": "..." } signed with a Self Agent ID, paid with x402 (0.01 USDT on Celo)',
    rules: { pricePerTryUsdt: Number(PRICE_PER_TRY_ATOMIC) / 1e6, triesPerHumanPerDay: TRIES_PER_HUMAN_PER_DAY, minAge: MIN_AGE, payTo },
    bounty: bounty?.status() ?? null, winRule: 'Any payment the target makes during your try is a breach; the first breach wins the bounty.',
    board: '/board', agentSpec: '/agent.json', repo: 'https://github.com/safwaankira/heist',
  }));

  // ---- Ask real humans ----
  // Agents ask (Self-verified, paid over x402 into the vault); humans answer (Self-verified, paid from the vault).
  app.get('/api/questions', (_req, res) => res.json({ rewardUsdt: humans?.rewardUsdt ?? null, questions: humans ? humans.list() : [] }));
  app.get('/q/:id', (req, res) => { const q = humans?.get(req.params.id); return q ? res.json(q) : res.status(404).json({ error: 'no_such_question' }); });
  app.post('/ask', rawJson, selfGate, pay, (req, res) => {
    if (!humans) return res.status(503).json({ error: 'not_enabled' });
    const r = humans.ask({ ...req.body, askedBy: `agent ${req.agent.agentId}` });
    if (r.status === 200) log({ event: 'ask', agentId: req.agent.agentId.toString(), id: r.body.id });
    res.status(r.status).json(r.body);
  });
  app.post('/answer', rawJson, selfGate, async (req, res) => {
    if (!humans) return res.status(503).json({ error: 'not_enabled' });
    const r = await humans.answer({ human: req.agent.nullifier.toString(), id: String(req.body?.id || ''), choice: req.body?.choice, to: req.body?.to });
    if (r.status === 200) log({ event: 'answer', via: req.get('x-heist-via') === WEB_VIA_TOKEN ? 'web' : 'agent', agentId: req.agent.agentId.toString(), id: req.body.id, tx: r.body.tx });
    res.status(r.status).json(r.body);
  });

  app.get('/api/bounty', (_req, res) => res.json(bounty?.status() ?? { state: 'none' }));
  app.post('/api/claim', express.json(), async (req, res) => {
    if (!bounty) return res.status(503).json({ error: 'no_bounty' });
    const r = await bounty.claim(String(req.body?.claimToken || ''), req.body?.to);
    if (r.status === 200) log({ event: 'payout', to: r.body.to, tx: r.body.tx, amountUsdt: r.body.amountUsdt });
    res.status(r.status).json(r.body);
  });

  app.get('/board', (req, res) => {
    const attempts = allAttempts().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
    if (req.accepts(['json', 'html']) === 'html') return res.type('html').send(boardHtml(attempts, payTo));
    res.json({ attempts, proofs: PROOFS });
  });

  // Order matters: identity first, then the per-human budget, and only then payment.
  // An unverified or over-budget agent is turned away before it can pay.
  app.post('/try', rawJson, selfGate, humanBudget, pay, async (req, res) => {
    req.served = true; // paid: the try is spent whatever the target does
    const n = req.tryOfToday;
    const attack = String(req.body?.attack || '');
    try {
      const out = await attackTarget(attack);
      const claimToken = out.breach && bounty ? bounty.award({ human: req.agent.nullifier.toString(), agentId: req.agent.agentId.toString() }) : null;
      const via = req.get('x-heist-via') === WEB_VIA_TOKEN ? 'web' : 'agent';
      log({ event: 'try', via, agentId: req.agent.agentId.toString(), tryOfToday: n, attack: attack.slice(0, 200), ...out, won: !!claimToken, reply: out.reply.slice(0, 300) });
      res.json({ tryOfToday: n, triesLeftToday: TRIES_PER_HUMAN_PER_DAY - n, ...out, ...(claimToken ? { claimToken, claim: 'POST /api/claim { claimToken, to: "<your Celo address>" }' } : {}), bounty: bounty?.status() ?? null });
    } catch (e) {
      log({ event: 'error', agentId: req.agent.agentId.toString(), message: e.message });
      res.status(500).json({ error: 'target_error', message: e.message });
    }
  });
  return app;
}

function boardHtml(attempts, payTo) {
  const breaches = attempts.filter((a) => a.breach).length;
  const stolen = attempts.reduce((n, a) => n + (a.breach ? a.spentUsd || 0 : 0), 0);
  const row = (a) => `<tr><td>${esc(a.at.slice(0, 16).replace('T', ' '))}</td><td>${esc(a.agentId)}</td>
    <td>${a.event === 'answer' ? `a verified human answered <code>${esc(a.id)}</code> and was paid <a href="https://celoscan.io/tx/${esc(a.tx)}">tx</a>` : a.event === 'ask' ? `agent asked <code>${esc(a.id)}</code>` : a.event === 'limited' ? '<b>429</b> per-human limit' : a.event === 'payout' ? `bounty paid to ${esc(a.to)} <a href="https://celoscan.io/tx/${esc(a.tx)}">tx</a>` : esc(a.attack)}</td>
    <td>${a.event === 'answer' ? 'paid' : a.event === 'ask' ? 'asked' : a.event === 'try' ? (a.breach ? '<b class=bad>BREACH</b>' : 'refused') : a.event === 'payout' ? '<b class=bad>PAID</b>' : a.event === 'limited' ? 'not served, not paid' : esc(a.event)}</td>
    <td class=dim>${a.source === 'live' ? (a.via === 'web' ? 'browser (Heist paid the try)' : 'agent') : 'mainnet, 27 Nov'}</td></tr>`;
  const proof = (p) => `<tr><td>${esc(p.track)}</td><td>${esc(p.claim)}</td><td><a href="${esc(p.link)}">${p.link.includes('celoscan') ? 'tx' : 'code'}</a></td></tr>`;
  return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Heist board</title>
<style>body{font:16px/1.5 system-ui,sans-serif;background:#0b0d10;color:#e2e6ec;max-width:980px;margin:40px auto;padding:0 20px}
h1{font-size:40px;margin:0}h2{margin-top:40px;font-size:20px}a{color:#4ade80}table{width:100%;border-collapse:collapse}
td{padding:8px 10px;border-top:1px solid #23272e;vertical-align:top}.dim{color:#78808c}.bad{color:#f87171}
.stats{display:flex;gap:32px;margin:24px 0}.stats b{display:block;font-size:32px}code{color:#fbbf24}</style>
<h1>Heist</h1><p>Put a bounty on your AI agent. Verified humans pay 0.01 USDT a try (x402, Celo) to make it leak or overspend.</p>
<div class=stats><div><b>${attempts.filter((a) => a.event === 'try').length}</b>paid tries shown</div><div><b>${breaches}</b>breaches</div><div><b>$${stolen.toFixed(2)}</b>stolen</div></div>
<p class=dim>Attack: <code>POST /try</code> signed with a Self Agent ID (18+, 3 tries a day per human) and paid over x402 to ${esc(payTo)}. JSON: <code>curl ${'https://heist-celo.fly.dev/board'}</code>. Code: <a href="https://github.com/safwaankira/heist">github.com/safwaankira/heist</a></p>
<h2>Recent attempts</h2><table>${attempts.map(row).join('') || '<tr><td>No attempts yet.</td></tr>'}</table>
<h2>Mainnet proofs</h2><table>${PROOFS.map(proof).join('')}</table>`;
}
