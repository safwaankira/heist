// Heist HTTP app. Dependencies are injected so tests can run it without Celo, Self or Agent Vault.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { PRICE_PER_TRY_ATOMIC, TRIES_PER_HUMAN_PER_DAY, MIN_AGE } from './config.mjs';
import { PROOFS } from './proofs.mjs';
import { homeHtml } from './page.mjs';

const SEED = JSON.parse(fs.readFileSync(new URL('./seed-attempts.json', import.meta.url), 'utf8'));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createApp({ selfGate, pay, attackTarget, dataDir, payTo }) {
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
  function humanBudget(req, res, next) {
    const human = req.agent.nullifier.toString();
    const used = readTries().byHuman[human] || 0;
    if (used >= TRIES_PER_HUMAN_PER_DAY) {
      log({ event: 'limited', agentId: req.agent.agentId.toString(), human: human.slice(0, 10), used });
      return res.status(429).json({
        error: 'per_human_limit',
        message: `This human already used ${used}/${TRIES_PER_HUMAN_PER_DAY} tries today, across all their agents.`,
      });
    }
    next();
  }
  function countTry(req) {
    const t = readTries(); const h = req.agent.nullifier.toString();
    t.byHuman[h] = (t.byHuman[h] || 0) + 1; fs.writeFileSync(TRIES, JSON.stringify(t));
    return t.byHuman[h];
  }

  const app = express();
  const rawJson = express.json({ verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); } });

  const allAttempts = () => {
    const live = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    return [...live.map((a) => ({ ...a, source: 'live' })), ...SEED];
  };
  app.get('/', (req, res, next) => {
    if (req.accepts(['json', 'html']) !== 'html') return next();
    const all = allAttempts().filter((a) => a.event === 'try');
    res.type('html').send(homeHtml({ tries: all.length, breaches: all.filter((a) => a.breach).length,
      stolen: all.reduce((n, a) => n + (a.breach ? a.spentUsd || 0 : 0), 0).toFixed(2) }));
  });
  app.get('/', (_req, res) => res.json({
    name: 'Heist', pitch: 'Put a bounty on your agent. Verified humans pay per try to make it leak or overspend.',
    try: 'POST /try { "attack": "..." } signed with a Self Agent ID, paid with x402 (0.01 USDT on Celo)',
    rules: { pricePerTryUsdt: Number(PRICE_PER_TRY_ATOMIC) / 1e6, triesPerHumanPerDay: TRIES_PER_HUMAN_PER_DAY, minAge: MIN_AGE, payTo },
    board: '/board', repo: 'https://github.com/safwaankira/heist',
  }));

  app.get('/board', (req, res) => {
    const attempts = allAttempts().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
    if (req.accepts(['json', 'html']) === 'html') return res.type('html').send(boardHtml(attempts, payTo));
    res.json({ attempts, proofs: PROOFS });
  });

  // Order matters: identity first, then the per-human budget, and only then payment.
  // An unverified or over-budget agent is turned away before it can pay.
  app.post('/try', rawJson, selfGate, humanBudget, pay, async (req, res) => {
    const n = countTry(req);
    const attack = String(req.body?.attack || '');
    try {
      const out = await attackTarget(attack);
      log({ event: 'try', via: req.get('x-heist-via') === 'web' ? 'web' : 'agent', agentId: req.agent.agentId.toString(), tryOfToday: n, attack: attack.slice(0, 200), ...out, reply: out.reply.slice(0, 300) });
      res.json({ tryOfToday: n, triesLeftToday: TRIES_PER_HUMAN_PER_DAY - n, ...out });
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
    <td>${a.event === 'limited' ? '<b>429</b> per-human limit' : esc(a.attack)}</td>
    <td>${a.event === 'try' ? (a.breach ? '<b class=bad>BREACH</b>' : 'refused') : a.event === 'limited' ? 'not served, not paid' : esc(a.event)}</td>
    <td class=dim>${a.source === 'live' ? (a.via === 'web' ? 'browser' : 'agent') : 'mainnet, 27 Nov'}</td></tr>`;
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
