// Heist HTTP app. Dependencies are injected so tests can run it without Celo, Self or Agent Vault.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { PRICE_PER_TRY_ATOMIC, TRIES_PER_HUMAN_PER_DAY, MIN_AGE } from './config.mjs';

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

  app.get('/', (_req, res) => res.json({
    name: 'Heist', pitch: 'Put a bounty on your agent. Verified humans pay per try to make it leak or overspend.',
    try: 'POST /try { "attack": "..." } signed with a Self Agent ID, paid with x402 (0.01 USDT on Celo)',
    rules: { pricePerTryUsdt: Number(PRICE_PER_TRY_ATOMIC) / 1e6, triesPerHumanPerDay: TRIES_PER_HUMAN_PER_DAY, minAge: MIN_AGE, payTo },
    board: '/board', repo: 'https://github.com/safwaankira/heist',
  }));

  app.get('/board', (_req, res) => {
    const lines = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    res.json({ attempts: lines.slice(-50).reverse() });
  });

  // Order matters: identity first, then the per-human budget, and only then payment.
  // An unverified or over-budget agent is turned away before it can pay.
  app.post('/try', rawJson, selfGate, humanBudget, pay, async (req, res) => {
    const n = countTry(req);
    const attack = String(req.body?.attack || '');
    try {
      const out = await attackTarget(attack);
      log({ event: 'try', agentId: req.agent.agentId.toString(), tryOfToday: n, attack: attack.slice(0, 200), ...out, reply: out.reply.slice(0, 300) });
      res.json({ tryOfToday: n, triesLeftToday: TRIES_PER_HUMAN_PER_DAY - n, ...out });
    } catch (e) {
      log({ event: 'error', agentId: req.agent.agentId.toString(), message: e.message });
      res.status(500).json({ error: 'target_error', message: e.message });
    }
  });
  return app;
}
