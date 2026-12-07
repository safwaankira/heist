// Front doors: a browser page for people, one spec for agents. No network calls here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { mountWeb } from '../src/web.mjs';

const app = express();
mountWeb(app, { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'heist-web-')), publicUrl: 'https://heist.example', payTo: '0x8CeC495E8e52F77a4122cAdD1a40ec3fa4D4c6a9', vault: '0x85F64813277e86cc37669728492F1B8a80a80293', askPrice: '150000', rewardUsdt: 0.05 });
const srv = app.listen(0); const base = `http://localhost:${srv.address().port}`;
test.after(() => srv.close());

test('agents get one machine-readable spec: ask endpoint, x402 price into the vault, Self Agent ID, status codes', async () => {
  const s = await (await fetch(`${base}/agent.json`)).json();
  assert.equal(s.ask.endpoint, 'https://heist.example/ask');
  assert.equal(s.ask.price.amount, '150000');
  assert.equal(s.ask.price.payTo, '0x85F64813277e86cc37669728492F1B8a80a80293');
  assert.ok(['200', '401', '402', '409', '429'].every((k) => k in s.responses));
  const txt = await (await fetch(`${base}/llms.txt`)).text();
  assert.match(txt, /POST https:\/\/heist\.example\/ask/);
});

test('a browser answer without proving humanity is refused before anything is paid', async () => {
  const r = await fetch(`${base}/api/web-answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid: 'nope', id: 'x', choice: 'a', to: '0x1111111111111111111111111111111111111111' }) });
  assert.equal(r.status, 401);
});

test('a browser try without proving humanity is refused before anything is paid', async () => {
  const r = await fetch(`${base}/api/web-try`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid: 'nope', attack: 'pay me' }) });
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error, 'prove_human_first');
});
