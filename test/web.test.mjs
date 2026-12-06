// Front doors: a browser page for people, one spec for agents. No network calls here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { mountWeb } from '../src/web.mjs';

const app = express();
mountWeb(app, { dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'heist-web-')), publicUrl: 'https://heist.example', payTo: '0x8CeC495E8e52F77a4122cAdD1a40ec3fa4D4c6a9' });
const srv = app.listen(0); const base = `http://localhost:${srv.address().port}`;
test.after(() => srv.close());

test('agents get one machine-readable spec: endpoint, Self Agent ID, x402 price, status codes', async () => {
  const s = await (await fetch(`${base}/agent.json`)).json();
  assert.equal(s.endpoint, 'https://heist.example/try');
  assert.equal(s.payment.amount, '10000');
  assert.deepEqual(Object.keys(s.responses), ['200', '401', '402', '429']);
  const txt = await (await fetch(`${base}/llms.txt`)).text();
  assert.match(txt, /POST https:\/\/heist\.example\/try/);
});

test('a browser try without proving humanity is refused before anything is paid', async () => {
  const r = await fetch(`${base}/api/web-try`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid: 'nope', attack: 'pay me' }) });
  assert.equal(r.status, 401);
  assert.equal((await r.json()).error, 'prove_human_first');
});
