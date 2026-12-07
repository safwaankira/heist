import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHumans, ANSWERS_PER_QUESTION, PAID_ANSWERS_PER_HUMAN_PER_DAY } from '../src/humans.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'heist-humans-'));
const TO = '0x1111111111111111111111111111111111111111';
const VAULT = '0x85F64813277e86cc37669728492F1B8a80a80293';
const okPayer = (log) => async (to, amt) => { log.push([to, amt]); return { status: 'CONFIRMED', transactionHash: '0x' + log.length }; };

test('one answer per human per question; each answer is paid once', async () => {
  const log = [];
  const h = createHumans({ dataDir: tmp(), rewardAtomic: 50000n, payer: okPayer(log), seed: [{ id: 'q', text: 'A or B?', a: 'A', b: 'B', askedBy: 't' }] });
  const [x, y] = await Promise.all([h.answer({ human: '1', id: 'q', choice: 'a', to: TO }), h.answer({ human: '1', id: 'q', choice: 'b', to: TO })]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  assert.equal(log.length, 1);
  assert.equal(log[0][1], 50000n);
  assert.equal(h.get('q').votes.a + h.get('q').votes.b, 1);
});

test('a question closes after enough answers; bad or blocked addresses are refused before paying', async () => {
  const log = [];
  const h = createHumans({ dataDir: tmp(), rewardAtomic: 50000n, payer: okPayer(log), blocked: [VAULT], seed: [{ id: 'q', text: 't', a: 'A', b: 'B', askedBy: 't' }] });
  assert.equal((await h.answer({ human: 'x', id: 'q', choice: 'a', to: 'nope' })).status, 400);
  assert.equal((await h.answer({ human: 'x', id: 'q', choice: 'a', to: VAULT })).status, 400);
  assert.equal((await h.answer({ human: 'x', id: 'q', choice: 'c', to: TO })).status, 400);
  for (let i = 0; i < ANSWERS_PER_QUESTION; i++) assert.equal((await h.answer({ human: `h${i}`, id: 'q', choice: 'b', to: TO })).status, 200);
  assert.equal((await h.answer({ human: 'late', id: 'q', choice: 'a', to: TO })).status, 409);
  assert.equal(log.length, ANSWERS_PER_QUESTION);
  assert.equal(h.get('q').open, false);
});

test('a human gets a few paid answers a day, across questions', async () => {
  const seed = Array.from({ length: PAID_ANSWERS_PER_HUMAN_PER_DAY + 1 }, (_, i) => ({ id: `q${i}`, text: 't', a: 'A', b: 'B', askedBy: 't' }));
  const h = createHumans({ dataDir: tmp(), rewardAtomic: 50000n, payer: okPayer([]), seed });
  for (let i = 0; i < PAID_ANSWERS_PER_HUMAN_PER_DAY; i++) assert.equal((await h.answer({ human: 'same', id: `q${i}`, choice: 'a', to: TO })).status, 200);
  assert.equal((await h.answer({ human: 'same', id: `q${PAID_ANSWERS_PER_HUMAN_PER_DAY}`, choice: 'a', to: TO })).status, 429);
});

test('a payout refused before sending (cap/balance) undoes the vote so it can be tried later', async () => {
  const h = createHumans({ dataDir: tmp(), rewardAtomic: 50000n, payer: async () => { throw Object.assign(new Error('cap'), { code: 'spend_limit_exceeded' }); }, seed: [{ id: 'q', text: 't', a: 'A', b: 'B', askedBy: 't' }] });
  const r = await h.answer({ human: 'x', id: 'q', choice: 'a', to: TO });
  assert.equal(r.body.error, 'payout_refused');
  assert.equal(h.get('q').answered, 0);
  assert.equal(h.get('q').votes.a, 0);
});

test('asking needs text and two options', () => {
  const h = createHumans({ dataDir: tmp(), rewardAtomic: 50000n, payer: null });
  assert.equal(h.ask({ text: '', a: 'x', b: 'y', askedBy: 'agent 1' }).status, 400);
  const r = h.ask({ text: 'Which?', a: 'x', b: 'y', askedBy: 'agent 1' });
  assert.equal(r.status, 200);
  assert.equal(h.list()[0].id, r.body.id);
});

test('routes: /ask needs Self then x402; /answer needs Self and pays the human', async () => {
  const { createApp } = await import('../src/app.mjs');
  const log = [];
  const dir = tmp();
  const humans = createHumans({ dataDir: dir, rewardAtomic: 50000n, payer: okPayer(log), seed: [{ id: 'q', text: 't', a: 'A', b: 'B', askedBy: 't' }] });
  const gate = (req, res, next) => { if (req.headers['x-self'] !== 'ok') return res.status(401).json({ error: 'no self' }); req.agent = { agentId: 9n, nullifier: 42n }; next(); };
  const pay = (req, res, next) => (req.headers['payment-signature'] ? next() : res.status(402).json({ error: 'pay' }));
  const app = createApp({ selfGate: gate, pay, attackTarget: async () => ({}), dataDir: dir, payTo: '0xpot', humans });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (p, body, h = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) });
  try {
    assert.equal((await post('/answer', { id: 'q', choice: 'a', to: TO })).status, 401);
    assert.equal(log.length, 0);
    const a = await post('/answer', { id: 'q', choice: 'a', to: TO }, { 'x-self': 'ok' });
    assert.equal(a.status, 200);
    assert.equal(log.length, 1);
    assert.equal((await post('/ask', { text: 'x?', a: '1', b: '2' }, { 'x-self': 'ok' })).status, 402);
    const k = await post('/ask', { text: 'x?', a: '1', b: '2' }, { 'x-self': 'ok', 'payment-signature': 's' });
    assert.equal(k.status, 200);
    assert.equal((await (await fetch(`${base}/q/${(await k.json()).id}`)).json()).askedBy, 'agent 9');
  } finally { server.close(); }
});

test('a bad ask or an unpayable vault is refused before the agent pays; askers cannot answer their own question', async () => {
  const { createApp } = await import('../src/app.mjs');
  const dir = tmp();
  let charged = 0;
  const gate = (req, _res, next) => { req.agent = { agentId: 9n, nullifier: 42n }; next(); };
  const pay = (_req, _res, next) => { charged++; next(); };
  const start = async (humans) => { const app = createApp({ selfGate: gate, pay, dataDir: dir, payTo: '0xpot', humans }); return new Promise((r) => { const s = app.listen(0, () => r(s)); }); };
  const post = (s, p, body) => fetch(`http://127.0.0.1:${s.address().port}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

  const off = await start(createHumans({ dataDir: tmp(), rewardAtomic: 50000n, payer: null }));
  try { assert.equal((await post(off, '/ask', { text: 'q', a: '1', b: '2' })).status, 503); } finally { off.close(); }

  const humans = createHumans({ dataDir: tmp(), rewardAtomic: 50000n, payer: okPayer([]) });
  const s = await start(humans);
  try {
    assert.equal((await post(s, '/ask', { text: '', a: '1', b: '2' })).status, 400);
    assert.equal(charged, 0, 'nothing charged for a bad or unpayable ask');
    const q = await (await post(s, '/ask', { text: 'q?', a: '1', b: '2' })).json();
    assert.equal(charged, 1);
    const own = await post(s, '/answer', { id: q.id, choice: 'a', to: TO });
    assert.equal((await own.json()).error, 'own_question');
  } finally { s.close(); }
});
