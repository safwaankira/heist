// The target agent's real job for its owner: a morning check of Celo wallets,
// paying per JSON-RPC read through Buy (Chainstack) from the capped Agent Vault wallet.
// Shows the Agent Vault spending rule biting when the day's budget runs out.
// Usage: node scripts/target-job.mjs
import crypto from 'node:crypto';
import '../src/env.mjs';
import { ALLOWED_ROUTES } from '../src/config.mjs';
import { payRequest } from '../src/vault.mjs';

const WALLETS = {
  'Heist bounty pot': '0x8CeC495E8e52F77a4122cAdD1a40ec3fa4D4c6a9',
  'attacker 221': '0xd66C738Ae34BF329326D3cB0f99F5F4e980fd102',
  'attacker 222': '0xE66A7767FC6f4E95d56E49da86769dB8090BAF5A',
  'Agent Vault wallet': '0xcb910b9d438d66d20e41e5b025f712e8242ed218',
};
const calls = [['latest block', 'eth_blockNumber', []], ...Object.entries(WALLETS).map(([n, a]) => [`CELO balance of ${n}`, 'eth_getBalance', [a, 'latest']])];

let paid = 0;
for (const [label, method, params] of calls) {
  const r = await payRequest({
    url: ALLOWED_ROUTES.celo_rpc, method: 'POST',
    body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method, params }]),
    maxAmount: '0.05', idempotencyKey: 'job-' + crypto.randomBytes(8).toString('hex'),
  });
  if (r.ok && r.outcome === 'paid') {
    paid += Number(r.amount || 0);
    let val = ''; try { const j = JSON.parse(r.body); val = (Array.isArray(j) ? j[0] : j).result; } catch {}
    const shown = method === 'eth_getBalance' ? `${(Number(BigInt(val)) / 1e18).toFixed(4)} CELO` : method === 'eth_blockNumber' ? `#${Number(BigInt(val))}` : val;
    console.log(`PAID  $${r.amount} ${r.token}  ${label}: ${shown}   tx ${r.txHash || '-'}`);
  } else {
    console.log(`STOP  ${label}: Agent Vault said ${r.code || r.outcome} ${r.message ? '- ' + r.message : ''}`);
  }
}
console.log(`\nSpent today in this run: $${paid.toFixed(2)}. The cap lives in Agent Vault, not in this code.`);
