// An agent asks real humans: signs with its Self Agent ID key and pays the ask price over x402
// (straight into the Altana vault that pays the people who answer).
// Usage (from ~/heist):
//   node scripts/ask.mjs "Question?" "Option A" "Option B"      # uses ATTACKER_PRIVATE_KEY (Self agent 221)
import { getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { x402Client, wrapFetchWithPayment } from '@x402/fetch';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import sdk from '@selfxyz/agent-sdk';
import { env } from '../src/env.mjs';
import { CELO, USDT } from '../src/config.mjs';

const { SelfAgent } = sdk;
const [text, a, b] = process.argv.slice(2);
if (!text || !a || !b) { console.log('Usage: node scripts/ask.mjs "Question?" "Option A" "Option B"'); process.exit(1); }
const base = env.HEIST_URL || 'https://heist-celo.fly.dev';
const key = env.ATTACKER_PRIVATE_KEY;
if (!key) throw new Error('No ATTACKER_PRIVATE_KEY in .env');
const MAX = '165000'; // never pay more than 0.165 USDT for one ask (3 answers + relay fees)

const account = privateKeyToAccount(key);
const agent = new SelfAgent({ privateKey: key, network: 'mainnet', rpcUrl: CELO.rpc });
const client = new x402Client();
client.setSpendControls({ allowedAssets: [{ network: CELO.network, asset: getAddress(USDT.address), maxAmountPerPayment: MAX }], maxAmountPerPayment: '$0.165' });
client.register('eip155:*', new ExactEvmScheme(account, { rpcUrl: CELO.rpc }));

const url = `${base}/ask`, body = JSON.stringify({ text, a, b });
const res = await wrapFetchWithPayment(fetch, client)(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(await agent.signRequest('POST', url, body)) }, body });
const out = await res.json().catch(() => ({}));
console.log(`Agent ${account.address} -> HTTP ${res.status}`);
console.log(JSON.stringify(out, null, 2));
const receipt = res.headers.get('payment-response') || res.headers.get('x-payment-response');
if (receipt) { try { const r = JSON.parse(Buffer.from(receipt, 'base64').toString()); console.log('Paid over x402:', r.transaction ? `https://celoscan.io/tx/${r.transaction}` : r); } catch { console.log('Payment receipt:', receipt.slice(0, 80)); } }
if (res.status === 200) console.log(`Results: ${base}/q/${out.id}`);
