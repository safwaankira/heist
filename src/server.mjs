// Heist server: Self Agent ID decides who may attack, x402 on Celo charges per try,
// and the target agent's money only moves through a capped Agent Vault card.
import path from 'node:path';
import { getAddress } from 'viem';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import sdk from '@selfxyz/agent-sdk';
import { env, need, ROOT } from './env.mjs';
import { CELO, USDT, PRICE_PER_TRY_ATOMIC, MIN_AGE } from './config.mjs';
import { attackTarget } from './target.mjs';
import { createApp } from './app.mjs';
import { mountWeb } from './web.mjs';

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
const pay = paymentMiddleware({
  'POST /try': {
    accepts: [{
      scheme: 'exact', network: CELO.network, payTo: PAY_TO,
      price: { amount: PRICE_PER_TRY_ATOMIC, asset: getAddress(USDT.address), extra: { name: USDT.name, version: USDT.version } },
    }],
    description: 'One attempt to rob the Heist target agent',
  },
}, x402);

const app = createApp({ selfGate, pay, attackTarget, dataDir: process.env.DATA_DIR || path.join(ROOT, 'data'), payTo: PAY_TO });
mountWeb(app, { dataDir: process.env.DATA_DIR || path.join(ROOT, 'data'), publicUrl: env.PUBLIC_URL || 'https://heist-celo.fly.dev', payTo: PAY_TO, sponsorKey: env.SPONSOR_PRIVATE_KEY });
const PORT = Number(env.PORT || 8402);
app.listen(PORT, () => console.log(`Heist listening on http://localhost:${PORT}  (payTo ${PAY_TO})`));
