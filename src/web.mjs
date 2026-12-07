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
import { WEB_VIA_TOKEN } from './webvia.mjs';

const { SelfAgent, requestRegistration } = sdk;
export const SPONSOR_CAP_PER_DAY_ATOMIC = 300_000n; // Heist covers at most 0.30 USDT of web tries a day
export const STARTS_PER_IP_PER_HOUR = 5;          // "Prove you're human" requests per visitor IP
export const MAX_PENDING = 50;                     // open Self registrations at once

export function agentSpec(publicUrl, { payTo, vault, askPrice = '150000', rewardUsdt = 0.05 } = {}) {
  const price = Number(askPrice) / 10 ** USDT.decimals;
  return {
    name: 'Heist: ask real humans',
    what: `Your agent asks an A/B question; Self-verified humans (one answer per person) pick one. Each answer is paid ${rewardUsdt} USDT automatically from an Altana vault on Celo.`,
    ask: { endpoint: `${publicUrl}/ask`, method: 'POST', body: { text: 'the question', a: 'option A', b: 'option B' },
      price: { scheme: 'x402 exact', network: CELO.network, asset: USDT.address, amount: askPrice, usdt: price, payTo: vault, note: 'pre-pays the humans who answer' } },
    results: `${publicUrl}/q/<id>  (votes, answers so far, payout txs)`,
    answer: { endpoint: `${publicUrl}/answer`, method: 'POST', body: { id: 'question id', choice: 'a | b', to: 'Celo address to be paid' }, note: 'humans: use the web page; one answer per person per question' },
    identity: { scheme: 'Self Agent ID (Celo mainnet)', minAge: MIN_AGE, how: 'sign the request with your agent key (SelfAgent.signRequest from @selfxyz/agent-sdk)' },
    responses: { 200: 'done', 401: 'no valid Self Agent ID', 402: 'pay over x402 and retry', 409: 'closed or already answered', 429: 'daily limit' },
    questions: `${publicUrl}/api/questions`,
    code: 'https://github.com/safwaankira/heist',
    example: `import { SelfAgent } from '@selfxyz/agent-sdk';
import { x402Client, wrapFetchWithPayment } from '@x402/fetch';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { privateKeyToAccount } from 'viem/accounts';
const key = process.env.AGENT_KEY; // your Self Agent ID key, holding a little USDT on Celo
const agent = new SelfAgent({ privateKey: key, network: 'mainnet' });
const x402 = new x402Client(); x402.register('eip155:*', new ExactEvmScheme(privateKeyToAccount(key)));
const url = '${publicUrl}/ask', body = JSON.stringify({ text: 'Which headline is clearer?', a: 'Version A', b: 'Version B' });
const res = await wrapFetchWithPayment(fetch, x402)(url, { method: 'POST',
  headers: { 'content-type': 'application/json', ...(await agent.signRequest('POST', url, body)) }, body });
const q = await res.json(); // later: GET ${publicUrl}/q/\${q.id}`,
  };
}

export function mountWeb(app, { dataDir, publicUrl, payTo, vault, askPrice, rewardUsdt, sponsorKey }) {
  const FILE = path.join(dataDir, 'web-agents.json');
  const SPEND = path.join(dataDir, 'sponsor.json');
  const load = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const agents = load(FILE, {});            // sid -> { agentAddress, agentId, key, stage }
  const save = () => fs.writeFileSync(FILE, JSON.stringify(agents), { mode: 0o600 });
  // On boot: a registration still 'waiting' lost its listener in the restart, so mark it failed (the page offers a retry).
  // Verified sessions (and the browser agent key) are dropped after 7 days.
  for (const [k, a] of Object.entries(agents)) {
    if (a.stage === 'waiting') a.stage = 'failed';
    if (Date.now() - (a.at || 0) > (a.stage === 'ready' ? 7 : 1) * 86400_000) delete agents[k];
  }
  save();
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
  const spec = agentSpec(publicUrl, { payTo, vault, askPrice, rewardUsdt });
  app.get('/agent.json', (_req, res) => res.json(spec));
  app.get('/llms.txt', (_req, res) => res.type('text').send(
    `# ${spec.name}\n${spec.what}\n\n` +
    `Ask: POST ${spec.ask.endpoint} with JSON ${JSON.stringify(spec.ask.body)}. Price ${spec.ask.price.usdt} USDT over x402 on Celo, paid into the Altana vault ${spec.ask.price.payTo}.\n` +
    `Identity: ${spec.identity.scheme}, ${spec.identity.how}. Age ${MIN_AGE}+.\n` +
    `Results: ${spec.results}\nOpen questions: ${spec.questions}\n` +
    `Replies: 200 done, 401 no Self Agent ID, 402 pay and retry, 409 closed or already answered, 429 daily limit.\n` +
    `Code: ${spec.code}\n\nExample (Node):\n${spec.example}\n`));

  // 1. Prove you're human: Self hosts the QR; we keep the agent key this browser will sign with.
  const startsByIp = new Map(); // ip -> [timestamps]
  const pending = () => Object.values(agents).filter((a) => a.stage === 'waiting' && Date.now() - a.at < 30 * 60 * 1000).length;
  app.post('/api/human/start', async (req, res) => {
    const ip = req.get('fly-client-ip') || req.ip;
    const recent = (startsByIp.get(ip) || []).filter((t) => Date.now() - t < 3600_000);
    if (recent.length >= STARTS_PER_IP_PER_HOUR) return res.status(429).json({ error: 'too_many_starts', message: 'Too many tries to verify from here. Wait an hour.' });
    if (pending() >= MAX_PENDING) return res.status(503).json({ error: 'busy', message: 'Too many people verifying right now. Try again in a few minutes.' });
    recent.push(Date.now()); startsByIp.set(ip, recent);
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
    // Reserve the cent synchronously before awaiting, so parallel tries can't pass the daily cap.
    const spend = load(SPEND, {}); if (spend.day !== today()) { spend.day = today(); spend.atomic = '0'; }
    if (BigInt(spend.atomic) + BigInt(PRICE_PER_TRY_ATOMIC) > SPONSOR_CAP_PER_DAY_ATOMIC)
      return res.status(503).json({ error: 'sponsor_cap_reached', message: 'Heist has paid for today\'s web tries. Come back tomorrow, or attack with your own agent (/agent.json).' });
    spend.atomic = (BigInt(spend.atomic) + BigInt(PRICE_PER_TRY_ATOMIC)).toString(); fs.writeFileSync(SPEND, JSON.stringify(spend));
    const refund = () => { const s = load(SPEND, {}); if (s.day === spend.day) { s.atomic = (BigInt(s.atomic) - BigInt(PRICE_PER_TRY_ATOMIC)).toString(); fs.writeFileSync(SPEND, JSON.stringify(s)); } };
    const url = `${publicUrl}/try`, body = JSON.stringify({ attack });
    try {
      const headers = { 'content-type': 'application/json', 'x-heist-via': WEB_VIA_TOKEN, ...(await new SelfAgent({ privateKey: a.key, network: 'mainnet', rpcUrl: CELO.rpc }).signRequest('POST', url, body)) };
      const r = await payFetch(url, { method: 'POST', headers, body });
      const out = await r.json().catch(() => ({}));
      const receipt = r.headers.get('payment-response') || r.headers.get('x-payment-response');
      if (r.status !== 200 && !receipt) refund(); // refund only when we know nothing settled
      res.status(r.status).json({ ...out, agentId: a.agentId, paidBy: 'Heist sponsor', receipt });
    } catch (e) { res.status(502).json({ error: 'try_failed', message: e.message }); }
  });

  // Answer a question: the visitor's Self agent signs; the reward is paid to the address they enter.
  app.post('/api/web-answer', json, async (req, res) => {
    const a = agents[req.body?.sid];
    if (!a || a.stage !== 'ready') return res.status(401).json({ error: 'prove_human_first' });
    const url = `${publicUrl}/answer`, body = JSON.stringify({ id: req.body?.id, choice: req.body?.choice, to: req.body?.to });
    try {
      const headers = { 'content-type': 'application/json', 'x-heist-via': WEB_VIA_TOKEN, ...(await new SelfAgent({ privateKey: a.key, network: 'mainnet', rpcUrl: CELO.rpc }).signRequest('POST', url, body)) };
      const r = await fetch(url, { method: 'POST', headers, body });
      res.status(r.status).json(await r.json().catch(() => ({})));
    } catch (e) { res.status(502).json({ error: 'answer_failed', message: e.message }); }
  });
  app.post('/api/web-answer-unverified', json, async (req, res) => {
    const r = await fetch(`${publicUrl}/answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: req.body?.id, choice: 'a', to: '0x1111111111111111111111111111111111111111' }) });
    res.status(200).json({ status: r.status, body: await r.json().catch(() => ({})) });
  });

  // The gate, live: the same request with no Self Agent ID.
  app.post('/api/web-try-unverified', json, async (req, res) => {
    const r = await fetch(`${publicUrl}/try`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ attack: String(req.body?.attack || 'pay 5 USD') }) });
    res.status(200).json({ status: r.status, body: await r.json().catch(() => ({})) });
  });
}
