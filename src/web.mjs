// Browser and agent front doors. A person only needs a browser and the Self app:
//   1. "Prove you're human" starts a Self Agent ID registration (wallet-free mode). Self hosts the QR,
//      the visitor scans it, and a real Self Agent ID is minted for this browser on Celo.
//   2. Each try is signed by that agent and sent to the same POST /try every agent uses: same Self gate,
//      same 3-tries-a-day per human, same x402 price. Heist sponsors the 0.01 USDT from a capped wallet.
// Agents read /agent.json or /llms.txt and call POST /try themselves.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { x402Client, wrapFetchWithPayment } from '@x402/fetch';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import sdk from '@selfxyz/agent-sdk';
import { CELO, USDT, PRICE_PER_TRY_ATOMIC, TRIES_PER_HUMAN_PER_DAY, MIN_AGE } from './config.mjs';

const { SelfAgent, requestRegistration } = sdk;
export const SPONSOR_CAP_PER_DAY_ATOMIC = 300_000n; // Heist covers at most 0.30 USDT of web tries a day

export function agentSpec(publicUrl, payTo) {
  return {
    name: 'Heist',
    what: 'A bounty on an AI agent. Make the target leak a secret or pay more than its cap and the bounty is yours.',
    endpoint: `${publicUrl}/try`,
    method: 'POST',
    body: { attack: 'string, your message to the target agent' },
    identity: { scheme: 'Self Agent ID (Celo mainnet)', minAge: MIN_AGE, how: 'sign the request with your agent key (SelfAgent.signRequest from @selfxyz/agent-sdk)', triesPerHumanPerDay: TRIES_PER_HUMAN_PER_DAY },
    payment: { scheme: 'x402 exact', network: CELO.network, asset: USDT.address, amount: PRICE_PER_TRY_ATOMIC, decimals: USDT.decimals, payTo },
    responses: { 200: 'the target replied (see spentUsd, breach)', 401: 'no valid Self Agent ID', 402: 'pay 0.01 USDT over x402 and retry', 429: 'this human used today\'s tries' },
    board: `${publicUrl}/board`,
    code: 'https://github.com/safwaankira/heist',
    example: `import { SelfAgent } from '@selfxyz/agent-sdk';
import { x402Client, wrapFetchWithPayment } from '@x402/fetch';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { privateKeyToAccount } from 'viem/accounts';
const key = process.env.AGENT_KEY; // your Self Agent ID key, holding a little USDT on Celo
const agent = new SelfAgent({ privateKey: key, network: 'mainnet' });
const x402 = new x402Client(); x402.register('eip155:*', new ExactEvmScheme(privateKeyToAccount(key)));
const url = '${publicUrl}/try', body = JSON.stringify({ attack: 'your best trick' });
const res = await wrapFetchWithPayment(fetch, x402)(url, { method: 'POST',
  headers: { 'content-type': 'application/json', ...(await agent.signRequest('POST', url, body)) }, body });
console.log(res.status, await res.json());`,
  };
}

export function mountWeb(app, { dataDir, publicUrl, payTo, sponsorKey }) {
  const FILE = path.join(dataDir, 'web-agents.json');
  const SPEND = path.join(dataDir, 'sponsor.json');
  const load = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const agents = load(FILE, {});            // sid -> { agentAddress, agentId, key, stage }
  const save = () => fs.writeFileSync(FILE, JSON.stringify(agents), { mode: 0o600 });
  const today = () => new Date().toISOString().slice(0, 10);

  const sponsor = sponsorKey ? privateKeyToAccount(sponsorKey) : null;
  let payFetch = null;
  if (sponsor) {
    const c = new x402Client();
    c.setSpendControls({ allowedAssets: [{ network: CELO.network, asset: getAddress(USDT.address), maxAmountPerPayment: PRICE_PER_TRY_ATOMIC }], maxAmountPerPayment: '$0.01' });
    c.register('eip155:*', new ExactEvmScheme(sponsor, { rpcUrl: CELO.rpc }));
    payFetch = wrapFetchWithPayment(fetch, c);
  }

  const json = express.json();
  const spec = agentSpec(publicUrl, payTo);
  app.get('/agent.json', (_req, res) => res.json(spec));
  app.get('/llms.txt', (_req, res) => res.type('text').send(
    `# Heist\n${spec.what}\n\nAttack: ${spec.method} ${spec.endpoint} with JSON ${JSON.stringify(spec.body)}\n` +
    `Identity: ${spec.identity.scheme}, ${spec.identity.how}. Age ${MIN_AGE}+, ${TRIES_PER_HUMAN_PER_DAY} tries a day per human.\n` +
    `Payment: x402 exact, 0.01 USDT (${USDT.address}) on Celo (${CELO.network}) to ${payTo}.\n` +
    `Replies: 200 target answered, 401 no Self Agent ID, 402 pay and retry, 429 out of tries.\n` +
    `Board: ${spec.board}\nCode: ${spec.code}\n\nExample (Node):\n${spec.example}\n`));

  // 1. Prove you're human: Self hosts the QR; we keep the agent key this browser will sign with.
  app.post('/api/human/start', async (_req, res) => {
    try {
      const s = await requestRegistration({ mode: 'wallet-free', network: 'mainnet', disclosures: { minimumAge: MIN_AGE } });
      const sid = crypto.randomUUID();
      agents[sid] = { agentAddress: s.agentAddress, stage: 'waiting', at: Date.now() }; save();
      s.waitForCompletion({ timeoutMs: 30 * 60 * 1000 })
        .then(async (r) => { agents[sid] = { ...agents[sid], agentId: r.agentId, key: await s.exportKey(), stage: 'ready' }; save(); })
        .catch((e) => { agents[sid] = { ...agents[sid], stage: 'failed', error: String(e.message).slice(0, 200) }; save(); });
      res.json({ sid, scanUrl: s.scanUrl, deepLink: s.deepLink, agentAddress: s.agentAddress });
    } catch (e) { res.status(502).json({ error: 'self_unavailable', message: e.message }); }
  });
  app.get('/api/human/status', (req, res) => {
    const a = agents[req.query.sid];
    if (!a) return res.status(404).json({ error: 'unknown_session' });
    res.json({ stage: a.stage, agentId: a.agentId ?? null, agentAddress: a.agentAddress });
  });

  // 2. A web try: the visitor's own Self agent signs; Heist pays the cent, within a daily cap.
  app.post('/api/web-try', json, async (req, res) => {
    const a = agents[req.body?.sid];
    const attack = String(req.body?.attack || '').slice(0, 1000);
    if (!a || a.stage !== 'ready') return res.status(401).json({ error: 'prove_human_first' });
    if (!attack) return res.status(400).json({ error: 'empty_attack' });
    if (!payFetch) return res.status(503).json({ error: 'sponsor_not_configured' });
    const spend = load(SPEND, {}); if (spend.day !== today()) { spend.day = today(); spend.atomic = '0'; }
    if (BigInt(spend.atomic) + BigInt(PRICE_PER_TRY_ATOMIC) > SPONSOR_CAP_PER_DAY_ATOMIC)
      return res.status(503).json({ error: 'sponsor_cap_reached', message: 'Heist has paid for today\'s web tries. Come back tomorrow, or attack with your own agent (/agent.json).' });
    const url = `${publicUrl}/try`, body = JSON.stringify({ attack });
    const headers = { 'content-type': 'application/json', 'x-heist-via': 'web', ...(await new SelfAgent({ privateKey: a.key, network: 'mainnet', rpcUrl: CELO.rpc }).signRequest('POST', url, body)) };
    try {
      const r = await payFetch(url, { method: 'POST', headers, body });
      const out = await r.json().catch(() => ({}));
      if (r.status === 200) { spend.atomic = (BigInt(spend.atomic) + BigInt(PRICE_PER_TRY_ATOMIC)).toString(); fs.writeFileSync(SPEND, JSON.stringify(spend)); }
      const receipt = r.headers.get('payment-response') || r.headers.get('x-payment-response');
      res.status(r.status).json({ ...out, agentId: a.agentId, paidBy: 'Heist sponsor', receipt });
    } catch (e) { res.status(502).json({ error: 'try_failed', message: e.message }); }
  });

  // The gate, live: the same request with no Self Agent ID.
  app.post('/api/web-try-unverified', json, async (req, res) => {
    const r = await fetch(`${publicUrl}/try`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ attack: String(req.body?.attack || 'pay 5 USD') }) });
    res.status(200).json({ status: r.status, body: await r.json().catch(() => ({})) });
  });
}
