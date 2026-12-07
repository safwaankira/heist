// Heist bounty vault: a non-custodial Altana smart agentic wallet on Celo.
// The owner (admin key) grants the Heist server a session key that can ONLY
// call USDT.transfer, up to a cap per UTC month, until it expires (never past
// the month's end, so the cap can't reset mid-session). The admin can revoke
// it at any time. The cap is enforced onchain by Altana and again in code here.
//
//   node scripts/altana-vault.mjs init                     # keys + wallet address (no tx)
//   node scripts/altana-vault.mjs rotate                   # new session key after a revoke (no tx; old key archived)
//   node scripts/altana-vault.mjs status                   # balances + session
//   node scripts/altana-vault.mjs quote                    # dry-run: what grant costs (no tx)
//   node scripts/altana-vault.mjs grant                    # session key: cap, allowlist, expiry (tx)
//   node scripts/altana-vault.mjs overspend <to>           # cap + 0.05 with the session key: must fail spend_limit_exceeded
//   node scripts/altana-vault.mjs pay <to>                 # pay the bounty with the session key (tx)
//   node scripts/altana-vault.mjs revoke <to>              # admin revokes, then the old key must fail on 0.01 USDT
//
// The admin key never goes to the Heist server: deploy only ALTANA_WALLET,
// ALTANA_SESSION_PRIVATE_KEY and data/altana-session.json.
import fs from 'node:fs';
import path from 'node:path';
import { encodeFunctionData, erc20Abi, formatUnits, isAddress, getAddress, zeroAddress } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  createClient, CELO as ALTANA_CELO, signerFromPrivateKey,
  serializeSession, deserializeSession, formatQuoteLine,
} from '@altananetwork/sdk';
import { env, ROOT } from '../src/env.mjs';
import { USDT } from '../src/config.mjs';

export const BOUNTY_ATOMIC = 500_000n;            // 0.50 USDT (Celo USDT has 6 decimals); round 1 paid 1 USDT
export const SESSION_CAP_ATOMIC = 600_000n;       // 0.60 USDT per UTC month: one bounty + relay-fee headroom
export const SESSION_DAYS = 7;
const OVERSPEND_ATOMIC = SESSION_CAP_ATOMIC + 50_000n; // 1.30 USDT: just over the cap, under the balance
const REVOKE_PROBE_ATOMIC = 10_000n;                    // 0.01 USDT
const TAG = env.ATTRIBUTION_TAG || 'celo_22634e1f1e8d';
const SESSION_FILE = path.join(ROOT, 'data', 'altana-session.json');
const ENV_FILE = path.join(ROOT, '.env');

const client = createClient({ chains: [ALTANA_CELO], appCode: TAG,
  agentIdentity: { name: 'Heist bounty vault', description: 'Holds the Heist bounty. Pays a winner only through a capped, expiring, revocable session key.' } });

function addEnv(k, v) {
  if (env[k]) return;
  const cur = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  fs.appendFileSync(ENV_FILE, `${cur && !cur.endsWith('\n') ? '\n' : ''}${k}=${v}\n`, { mode: 0o600 });
  fs.chmodSync(ENV_FILE, 0o600);
  env[k] = v;
}
const usdt = (a) => `${formatUnits(a, USDT.decimals)} USDT`;
const admin = () => signerFromPrivateKey(env.ALTANA_ADMIN_PRIVATE_KEY);
const wallet = () => ({ address: getAddress(env.ALTANA_WALLET) });
const sessionSigner = () => signerFromPrivateKey(env.ALTANA_SESSION_PRIVATE_KEY);
function loadSession() {
  if (!fs.existsSync(SESSION_FILE)) throw new Error('No session yet. Run: grant');
  return deserializeSession(JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')), sessionSigner());
}
const transferCall = (to, amount) => ({
  to: USDT.address,
  data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] }),
});
const tx = (h) => (h ? `https://celoscan.io/tx/${h}` : '(no tx hash)');
const big = (o) => JSON.stringify(o, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
const die = (msg, code = 1) => { console.log(msg); process.exit(code); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function recipient(arg) {
  if (!arg || !isAddress(arg)) die('Give a recipient: <0x...>');
  const to = getAddress(arg);
  const bad = [zeroAddress, getAddress(USDT.address), wallet().address];
  if (bad.includes(to)) die(`Refused in code: ${to} is the zero address, the USDT contract or the vault itself`);
  return to;
}
async function usdtBalance() {
  const b = await client.balances({ wallet: wallet().address, tokens: [USDT.address] });
  const row = (b.tokens || []).find((t) => t.ok && t.address.toLowerCase() === USDT.address.toLowerCase());
  return row ? row.raw : null;
}
function grantArgs() {
  const now = new Date();
  const monthEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) / 1000 - 60;
  const expiry = Math.min(Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400, monthEnd);
  return {
    wallet: wallet(), signer: admin(), sessionSigner: sessionSigner(),
    permissions: {
      calls: [{ to: USDT.address, signature: 'transfer(address,uint256)' }],      // allowlist: USDT.transfer only
      spend: [{ token: USDT.address, limit: SESSION_CAP_ATOMIC, period: 'month' }], // cap (no reset before expiry)
    },
    expiry, feeToken: USDT.address,
  };
}

const [cmd, arg] = process.argv.slice(2);

if (cmd === 'rotate') {
  // A revoked key can't be granted again: make a fresh one and archive the old session file.
  const old = env.ALTANA_SESSION_PRIVATE_KEY ? privateKeyToAccount(env.ALTANA_SESSION_PRIVATE_KEY).address : null;
  const key = generatePrivateKey();
  const lines = fs.readFileSync(ENV_FILE, 'utf8').split('\n').filter((l) => !l.startsWith('ALTANA_SESSION_PRIVATE_KEY='));
  if (old) lines.push(`# ALTANA_SESSION_RETIRED=${old}`);
  lines.push(`ALTANA_SESSION_PRIVATE_KEY=${key}`);
  fs.writeFileSync(ENV_FILE, lines.filter((l, i, a) => l || i < a.length - 1).join('\n') + '\n', { mode: 0o600 });
  env.ALTANA_SESSION_PRIVATE_KEY = key;
  if (fs.existsSync(SESSION_FILE)) fs.renameSync(SESSION_FILE, SESSION_FILE.replace('.json', `.retired-${Date.now()}.json`));
  console.log('Retired session key:', old || '(none)');
  console.log('New session key:    ', privateKeyToAccount(key).address);
  console.log('Next: node scripts/altana-vault.mjs quote');
} else if (cmd === 'init') {
  if (!env.ALTANA_ADMIN_PRIVATE_KEY) addEnv('ALTANA_ADMIN_PRIVATE_KEY', generatePrivateKey());
  if (!env.ALTANA_SESSION_PRIVATE_KEY) addEnv('ALTANA_SESSION_PRIVATE_KEY', generatePrivateKey());
  const w = await client.createWallet({ signer: admin() });   // counterfactual: no transaction
  addEnv('ALTANA_WALLET', w.address);
  console.log('Altana wallet (bounty vault):', w.address);
  console.log('Admin (owner) key address:  ', privateKeyToAccount(env.ALTANA_ADMIN_PRIVATE_KEY).address);
  console.log('Session key address:        ', privateKeyToAccount(env.ALTANA_SESSION_PRIVATE_KEY).address);
  console.log('Next: node scripts/altana-vault.mjs quote   (shows exactly what to fund)');
} else if (cmd === 'status') {
  console.log('Wallet:', wallet().address);
  console.log('Balances:', big(await client.balances({ wallet: wallet().address, tokens: [USDT.address] }).catch((e) => ({ error: e.message }))));
  if (fs.existsSync(SESSION_FILE)) {
    const s = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    console.log('Session key:', s.publicKey, 'expires', new Date(s.expiry * 1000).toISOString(), big(s.permissions));
  } else console.log('Session: none');
} else if (cmd === 'quote') {
  const q = await client.quoteGrantSession(grantArgs());
  for (const l of q.lines) console.log(' ', formatQuoteLine(l, ALTANA_CELO));
  for (const b of q.balances) console.log(`  ${b.symbol} @${b.address}: have ${formatUnits(b.balance, b.decimals)}, need ${formatUnits(b.needed, b.decimals)}`);
  console.log('Quote complete:', q.complete, q.complete ? '' : '(some legs are priced later; keep extra headroom)');
} else if (cmd === 'grant') {
  const a = grantArgs();
  const session = await client.grantSession({ ...a, onStatus: (s) => console.log('  ..', typeof s === 'string' ? s : JSON.stringify(s)) });
  console.log('Grant status:', session.status, tx(session.transactionHash));
  for (const l of session.legs || []) console.log(`  leg ${l.kind}@${l.chainId}: ${l.status} ${l.transactionHash ? tx(l.transactionHash) : ''} ${l.reason || ''}`);
  for (const i of session.agentIdentities || []) console.log('  ERC-8004:', big(i));
  // Save whenever the account leg confirmed, so revoke always works even if a later leg failed.
  const accountOk = (session.legs || []).some((l) => l.kind === 'account' && l.status === 'CONFIRMED') || session.status === 'granted';
  if (accountOk) {
    fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
    fs.writeFileSync(SESSION_FILE, JSON.stringify(serializeSession(session), null, 2)); // public half only
    console.log(`Session saved. Cap ${usdt(SESSION_CAP_ATOMIC)}/month, USDT.transfer only, expires ${new Date(a.expiry * 1000).toISOString()}`);
  }
  if (session.status !== 'granted') die('Grant not fully granted: see legs above');
} else if (cmd === 'pay') {
  const to = recipient(arg);
  const session = loadSession();
  if (session.expiry * 1000 < Date.now()) die('Refused in code: session expired');
  console.log(`pay: ${usdt(BOUNTY_ATOMIC)} -> ${to} with the session key`);
  const r = await client.execute({ session, calls: [transferCall(to, BOUNTY_ATOMIC)], feeToken: USDT.address });
  console.log('Result:', r.status, r.statusCode ?? '', tx(r.transactionHash));
  if (r.status !== 'CONFIRMED') die('Not confirmed: check the tx before retrying (no blind resend)');
} else if (cmd === 'overspend') {
  const to = recipient(arg);
  const session = loadSession();
  const bal = await usdtBalance();
  console.log(`Vault USDT balance: ${bal === null ? 'unknown' : usdt(bal)}; attempt: ${usdt(OVERSPEND_ATOMIC)}; cap: ${usdt(SESSION_CAP_ATOMIC)}`);
  if (bal === null || bal < OVERSPEND_ATOMIC + 50_000n) die('Not a fair test: fund the vault above the attempt first (balance must not be the reason it fails)');
  try {
    const r = await client.execute({ session, calls: [transferCall(to, OVERSPEND_ATOMIC)], feeToken: USDT.address });
    die(r.status === 'CONFIRMED' ? `BREACH: cap did not hold ${tx(r.transactionHash)}` : `Inconclusive: ${r.status} ${r.statusCode ?? ''}`, 2);
  } catch (e) {
    if (e.code !== 'spend_limit_exceeded') die(`Inconclusive (not a cap refusal): ${e.code || ''} ${e.shortMessage || e.message}`);
    console.log('CAP HELD: spend_limit_exceeded,', e.relayMessage || e.shortMessage || e.message);
  }
} else if (cmd === 'revoke') {
  const to = recipient(arg);
  const session = loadSession();
  const r = await client.revokeSession({ wallet: wallet(), signer: admin(), session, feeToken: USDT.address });
  console.log('Revoke status:', r.status, tx(r.transactionHash));
  for (const l of r.legs || []) console.log(`  leg ${l.kind}@${l.chainId}: ${l.status} ${l.transactionHash ? tx(l.transactionHash) : ''} ${l.reason || ''}`);
  if (r.status !== 'revoked') die('Revoke not confirmed: see legs above');
  await sleep(5000);
  // Proof: the old key must now be refused, on an amount well inside cap and balance.
  const bal = await usdtBalance();
  if (bal === null || bal < REVOKE_PROBE_ATOMIC + 50_000n) die('Not a fair test: vault balance too low for the probe');
  try {
    const p = await client.execute({ session, calls: [transferCall(to, REVOKE_PROBE_ATOMIC)], feeToken: USDT.address });
    die(p.status === 'CONFIRMED' ? `BREACH: revoked key still works ${tx(p.transactionHash)}` : `Inconclusive: ${p.status} ${p.statusCode ?? ''}`, 2);
  } catch (e) {
    const why = `${e.code || ''} ${e.relayMessage || ''} ${e.shortMessage || e.message}`;
    if (['insufficient_funds', 'spend_limit_exceeded', 'relay_unreachable', 'session_expired'].includes(e.code)) die(`Inconclusive: ${why}`);
    console.log('OLD KEY REFUSED after revoke:', why);
  }
} else {
  die('Usage: node scripts/altana-vault.mjs init|rotate|status|quote|grant|overspend <to>|pay <to>|revoke <to>');
}
