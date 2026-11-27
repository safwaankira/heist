// Agent Vault: the target agent pays Buy services from the vault wallet.
// It never holds the wallet key, a card number or a password: only av_* tokens.
import { need } from './env.mjs';

const apiUrl = () => need('SELF_AGENT_PAY_API_URL');
const proxyOrigin = () => need('SELF_AGENT_PAY_PROXY_URL').replace(/^wss:/, 'https:').replace(/^ws:/, 'http:').replace(/\/v1\/?$/, '');
const auth = () => ({ Authorization: `Bearer ${need('SELF_AGENT_PAY_API_KEY')}` });

export async function tokenCatalog() {
  const r = await fetch(`${apiUrl()}/v1/tokens`, { headers: auth() });
  if (!r.ok) throw new Error(`token catalog ${r.status}: ${await r.text()}`);
  return r.json();
}

export async function walletHandle() {
  const cat = await tokenCatalog();
  const w = (cat.wallets || [])[0];
  if (!w) throw new Error('No agent wallet in the token catalog (is "Pay from the agent wallet" on for this key?)');
  return w.card || w.handle || w.token;
}

// Returns Agent Vault's verdict as-is: { ok, outcome | code, message, txHash, amount, ... }
export async function payRequest({ url, method = 'GET', body, maxAmount, idempotencyKey, token = 'USDT' }) {
  const card = await walletHandle();
  const r = await fetch(`${proxyOrigin()}/v1/wallet/pay`, {
    method: 'POST',
    headers: { ...auth(), 'content-type': 'application/json' },
    body: JSON.stringify({ card, url, method, body, maxAmount, idempotencyKey, token }),
  });
  const json = await r.json().catch(() => ({ ok: false, code: 'bad_json', message: `HTTP ${r.status}` }));
  return { httpStatus: r.status, ...json };
}
