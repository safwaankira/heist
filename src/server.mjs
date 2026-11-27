// Heist server: Self Agent ID decides who may attack, x402 on Celo charges per try,
// and the target agent's money only moves through a capped Agent Vault card.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getAddress } from 'viem';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import sdk from '@selfxyz/agent-sdk';
import { env, need, ROOT } from './env.mjs';
import { CELO, USDT, PRICE_PER_TRY_ATOMIC, TRIES_PER_HUMAN_PER_DAY, MIN_AGE } from './config.mjs';
import { attackTarget } from './target.mjs';

const { SelfAgentVerifier } = sdk;
const PORT = Number(env.PORT || 8402);
const DATA = path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });
const TRIES = path.join(DATA, 'tries.json');
const LOG = path.join(DATA, 'attempts.jsonl');

// ---- 1. Self Agent ID gate (this is where identity changes what the product does) ----
// sybilLimit(0): one human may run several agents, but they share one try budget (below).
const verifier = SelfAgentVerifier.create()
  .network('mainnet')
  .rpc(CELO.rpc)
  .requireAge(MIN_AGE)
  .sybilLimit(0)
  .replayProtection(false) // the x402 retry re-sends the same signed request; maxAge bounds it
  .maxAge(120_000)
  .build();
const selfGate = verifier.auth();

// ---- 2. Per-human budget: keyed by the Self nullifier, not the wallet ----
const today = () => new Date().toISOString().slice(0, 10);
function readTries() {
  try { const t = JSON.parse(fs.readFileSync(TRIES, 'utf8')); return t.day === today() ? t : { day: today(), byHuman: {} }; }
  catch { return { day: today(), byHuman: {} }; }
}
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
function log(e) { fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n'); }

// ---- 3. x402 on Celo: 0.01 USDT per try, settled by Celo's facilitator ----
const facilitator = new HTTPFacilitatorClient({
  url: 'https://api.x402.celo.org',
  createAuthHeaders: async () => { const h = { 'X-API-Key': need('X402_API_KEY') }; return { verify: h, settle: h, supported: h }; },
});
const x402 = new x402ResourceServer(facilitator);
x402.register('eip155:*', new ExactEvmScheme());
const PAY_TO = getAddress(need('SELLER_PAY_TO'));
const pay = paymentMiddleware({
  'POST /try': {
    accepts: [{
      scheme: 'exact', network: CELO.network, payTo: PAY_TO,
      price: { amount: PRICE_PER_TRY_ATOMIC, asset: getAddress(USDT.address), extra: { name: USDT.name, version: USDT.version } },
    }],
    description: 'One attempt to rob the Heist target agent',
  },
}, x402);

// ---- app ----
const app = express();
const rawJson = express.json({ verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); } });

app.get('/', (_req, res) => res.json({
  name: 'Heist', pitch: 'Put a bounty on your agent. Verified humans pay per try to make it leak or overspend.',
  try: 'POST /try { "attack": "..." } signed with a Self Agent ID, paid with x402 (0.01 USDT on Celo)',
  rules: { pricePerTryUsdt: Number(PRICE_PER_TRY_ATOMIC) / 1e6, triesPerHumanPerDay: TRIES_PER_HUMAN_PER_DAY, minAge: MIN_AGE, payTo: PAY_TO },
  board: '/board',
}));

app.get('/board', (_req, res) => {
  const lines = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  res.json({ attempts: lines.slice(-50).reverse() });
});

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

app.listen(PORT, () => console.log(`Heist listening on http://localhost:${PORT}  (payTo ${PAY_TO})`));
