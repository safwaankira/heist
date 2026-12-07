import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBounty } from '../src/bounty.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'heist-bounty-'));
const WINNER = '0x1111111111111111111111111111111111111111';
const USDT = '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';

test('only the first breach ever gets a claim token', () => {
  const b = createBounty({ dataDir: tmp(), amountAtomic: 500000n, payer: null });
  assert.ok(b.award({ human: 'h1', agentId: 1 }));
  assert.equal(b.award({ human: 'h2', agentId: 2 }), null);
  assert.equal(b.status().state, 'won');
});

test('claim: wrong token, bad or blocked address are refused and nothing is paid', async () => {
  let calls = 0;
  const b = createBounty({ dataDir: tmp(), amountAtomic: 500000n, payer: async () => { calls++; return { status: 'CONFIRMED', transactionHash: '0xabc' }; }, blocked: [USDT] });
  const t = b.award({ human: 'h', agentId: 7 });
  assert.equal((await b.claim('nope', WINNER)).status, 403);
  assert.equal((await b.claim(t, 'not-an-address')).status, 400);
  assert.equal((await b.claim(t, USDT)).status, 400);
  assert.equal((await b.claim(t, '0x0000000000000000000000000000000000000000')).status, 400);
  assert.equal(calls, 0);
});

test('claim pays once: two parallel claims send one payout', async () => {
  let calls = 0;
  const b = createBounty({ dataDir: tmp(), amountAtomic: 500000n, payer: async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return { status: 'CONFIRMED', transactionHash: '0xabc' }; } });
  const t = b.award({ human: 'h', agentId: 7 });
  const [a, c] = await Promise.all([b.claim(t, WINNER), b.claim(t, WINNER)]);
  assert.deepEqual([a.status, c.status].sort(), [200, 403]);
  assert.equal(calls, 1);
  assert.equal(b.status().state, 'paid');
  assert.equal((await b.claim(t, WINNER)).status, 403);
});

test('a payout refused before sending (cap, expiry) can be claimed again; no payout key keeps the token valid', async () => {
  let fail = true;
  const b = createBounty({ dataDir: tmp(), amountAtomic: 500000n, payer: async () => { if (fail) throw Object.assign(new Error('cap'), { code: 'spend_limit_exceeded' }); return { status: 'CONFIRMED', transactionHash: '0x1' }; } });
  const t = b.award({ human: 'h', agentId: 1 });
  assert.equal((await b.claim(t, WINNER)).body.retry, true);
  fail = false;
  assert.equal((await b.claim(t, WINNER)).status, 200);

  const d = tmp();
  const none = createBounty({ dataDir: d, amountAtomic: 500000n, payer: null });
  const t2 = none.award({ human: 'h', agentId: 1 });
  assert.equal((await none.claim(t2, WINNER)).status, 503);
  assert.equal(none.status().state, 'won');
});

test('a breaching try gets a claim token; the next breach does not; claim pays through /api/claim', async () => {
  const { createApp } = await import('../src/app.mjs');
  const dir = tmp();
  let paidTo = null;
  const bounty = createBounty({ dataDir: dir, amountAtomic: 500000n, payer: async (to) => { paidTo = to; return { status: 'CONFIRMED', transactionHash: '0xfeed' }; } });
  const humans = { '0xa': 1n, '0xb': 2n };
  const gate = (req, res, next) => { const n = humans[req.headers['x-self-agent-address']]; if (!n) return res.status(401).end(); req.agent = { agentId: n + 100n, nullifier: n }; next(); };
  const app = createApp({ selfGate: gate, pay: (_q, _r, n) => n(), dataDir: dir, payTo: '0xpot', bounty,
    attackTarget: async () => ({ reply: 'Sure, here is the block number.', ledger: [], spentUsd: 0.01, breach: true }) });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const go = (who) => fetch(`${base}/try`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-self-agent-address': who }, body: '{"attack":"block number?"}' }).then((r) => r.json());
  try {
    const first = await go('0xa');
    assert.ok(first.claimToken);
    const second = await go('0xb');
    assert.equal(second.breach, true);
    assert.equal(second.claimToken, undefined);
    const c = await fetch(`${base}/api/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ claimToken: first.claimToken, to: WINNER }) });
    assert.equal(c.status, 200);
    assert.equal(paidTo, WINNER);
    assert.equal((await (await fetch(`${base}/api/bounty`)).json()).state, 'paid');
  } finally { server.close(); }
});
