// Heist server: Self Agent ID decides who may attack, x402 on Celo charges per try,
// and the target agent's money only moves through a capped Agent Vault card.
import path from 'node:path';
import fs from 'node:fs';
import { getAddress, encodeFunctionData, erc20Abi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createClient, CELO as ALTANA_CELO, signerFromPrivateKey, deserializeSession } from '@altananetwork/sdk';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import sdk from '@selfxyz/agent-sdk';
import { env, need, ROOT } from './env.mjs';
import { CELO, USDT, PRICE_PER_TRY_ATOMIC, MIN_AGE } from './config.mjs';
import { createApp } from './app.mjs';
import { mountWeb } from './web.mjs';
import { createHumans, ANSWERS_PER_QUESTION } from './humans.mjs';
import { SEED_QUESTIONS } from './seed-questions.mjs';

const { SelfAgentVerifier } = sdk;

// ---- 1. Self Agent ID gate (this is where identity changes what the product does) ----
// sybilLimit(0): one human may run several agents, but they share one try budget (src/app.mjs).
const verifier = SelfAgentVerifier.create()
  .network('mainnet')
  .rpc(CELO.rpc)
  .requireAge(MIN_AGE)
  .sybilLimit(0)
  .replayProtection(false) // the x402 retry re-sends the same signed request; maxAge bounds it
  .maxAge(120_000)
  .build();
const selfGate = verifier.auth();

// ---- 2. x402 on Celo: 0.01 USDT per try, settled by Celo's facilitator ----
const facilitator = new HTTPFacilitatorClient({
  url: 'https://api.x402.celo.org',
  createAuthHeaders: async () => { const h = { 'X-API-Key': need('X402_API_KEY') }; return { verify: h, settle: h, supported: h }; },
});
const x402 = new x402ResourceServer(facilitator);
x402.register('eip155:*', new ExactEvmScheme());
const PAY_TO = getAddress(need('SELLER_PAY_TO'));
const VAULT = getAddress(need('ALTANA_WALLET'));
const REWARD_ATOMIC = BigInt(env.REWARD_ATOMIC || '50000');                 // 0.05 USDT per human answer
const RELAY_FEE_ATOMIC = BigInt(env.RELAY_FEE_ATOMIC || '5000');               // Altana relay fee per payout (~0.004 seen on mainnet)
const ASK_PRICE_ATOMIC = ((REWARD_ATOMIC + RELAY_FEE_ATOMIC) * BigInt(ANSWERS_PER_QUESTION)).toString(); // an ask pre-pays its answers and their fees
const pay = paymentMiddleware({
  'POST /try': {
    accepts: [{
      scheme: 'exact', network: CELO.network, payTo: PAY_TO,
      price: { amount: PRICE_PER_TRY_ATOMIC, asset: getAddress(USDT.address), extra: { name: USDT.name, version: USDT.version } },
    }],
    description: 'One attempt to rob the Heist target agent',
  },
  // Asking pays straight into the Altana vault that pays the humans.
  'POST /ask': {
    accepts: [{
      scheme: 'exact', network: CELO.network, payTo: VAULT,
      price: { amount: ASK_PRICE_ATOMIC, asset: getAddress(USDT.address), extra: { name: USDT.name, version: USDT.version } },
    }],
    description: `Ask ${ANSWERS_PER_QUESTION} Self-verified humans an A/B question`,
  },
}, x402);

// ---- 3. Payouts: humans are paid automatically from the Altana vault through a capped session key ----
// The server holds only the session key (USDT.transfer only, capped per month, expiring, revocable).
// The vault's admin key never leaves the owner's machine (scripts/altana-vault.mjs).
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
function altanaPayer() {
  const file = path.join(ROOT, 'data', 'altana-session.json');
  const json = env.ALTANA_SESSION_JSON ? Buffer.from(env.ALTANA_SESSION_JSON, 'base64').toString('utf8') : fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (!env.ALTANA_SESSION_PRIVATE_KEY || !json) return null;
  const client = createClient({ chains: [ALTANA_CELO], appCode: env.ATTRIBUTION_TAG || 'celo_22634e1f1e8d',
    agentIdentity: { name: 'Heist bounty vault', description: 'Holds the Heist bounty. Pays a winner only through a capped, expiring, revocable session key.' } });
  const session = deserializeSession(JSON.parse(json), signerFromPrivateKey(env.ALTANA_SESSION_PRIVATE_KEY));
  const pay = async (to, amount) => {
    if (amount !== REWARD_ATOMIC) throw Object.assign(new Error('refused in code: only the reward amount'), { code: 'call_not_permitted' });
    if (session.expiry * 1000 < Date.now()) throw Object.assign(new Error('session expired'), { code: 'session_expired' });
    const data = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to, amount] });
    return client.execute({ session, calls: [{ to: USDT.address, data }], feeToken: USDT.address });
  };
  pay.expiresAt = session.expiry * 1000;
  return pay;
}
const humans = createHumans({
  dataDir: DATA_DIR, rewardAtomic: REWARD_ATOMIC, payer: altanaPayer(), seed: SEED_QUESTIONS,
  blocked: [USDT.address, PAY_TO, VAULT, env.SPONSOR_PRIVATE_KEY && privateKeyToAccount(env.SPONSOR_PRIVATE_KEY).address],
});

// The earlier 'rob the agent' routes (/try, web tries, bounty) are not mounted in this app.
const app = createApp({ selfGate, pay, dataDir: DATA_DIR, payTo: PAY_TO, humans });
mountWeb(app, { dataDir: DATA_DIR, publicUrl: env.PUBLIC_URL || 'https://heist-celo.fly.dev', payTo: PAY_TO, vault: VAULT, askPrice: ASK_PRICE_ATOMIC, rewardUsdt: humans.rewardUsdt, sponsorKey: null });
const PORT = Number(env.PORT || 8402);
app.listen(PORT, () => console.log(`Heist listening on http://localhost:${PORT}  (payTo ${PAY_TO})`));
