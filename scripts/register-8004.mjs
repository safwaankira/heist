// Registers Heist's agent on the ERC-8004 Identity Registry (Celo mainnet).
// Every tx is tagged with the hackathon attribution tag (ERC-8021 suffix).
// Run from ~/heist:  node scripts/register-8004.mjs
import fs from 'node:fs';
import { createPublicClient, createWalletClient, http, parseEventLogs } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo } from 'viem/chains';
import { withAttribution, verifyTx } from '@celo/attribution-tags';

const env = Object.fromEntries(
  fs.readFileSync('.env', 'utf8').split('\n')
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
if (fs.existsSync('state.json') && JSON.parse(fs.readFileSync('state.json')).agentId) {
  console.log('Already registered:', fs.readFileSync('state.json', 'utf8'));
  process.exit(0);
}

const REGISTRY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';
const abi = [
  { type: 'function', name: 'register', stateMutability: 'nonpayable',
    inputs: [{ name: 'agentURI', type: 'string' }], outputs: [{ name: 'agentId', type: 'uint256' }] },
  { type: 'event', name: 'Registered', inputs: [
    { name: 'agentId', type: 'uint256', indexed: true },
    { name: 'agentURI', type: 'string' },
    { name: 'owner', type: 'address', indexed: true } ] },
];

// Registration file, stored onchain as a data: URI (no hosting needed yet).
const card = {
  type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
  name: 'Heist',
  description: 'Put a bounty on your agent. Verified humans pay per try over x402 to make it leak or overspend; Self Agent ID gates attackers.',
  services: [],
  x402Support: true,
  active: true,
  supportedTrust: ['reputation'],
};
const agentURI = 'data:application/json;base64,' + Buffer.from(JSON.stringify(card)).toString('base64');

const account = privateKeyToAccount(env.AGENT_PRIVATE_KEY);
const transport = http('https://forno.celo.org');
const pub = createPublicClient({ chain: celo, transport });
const wallet = createWalletClient({ account, chain: celo, transport })
  .extend(withAttribution(env.ATTRIBUTION_TAG));

console.log('Agent wallet:', account.address);
const { request } = await pub.simulateContract({
  account, address: REGISTRY, abi, functionName: 'register', args: [agentURI],
});
const hash = await wallet.writeContract(request);
console.log('Tx sent:', hash);
const receipt = await pub.waitForTransactionReceipt({ hash });
const [ev] = parseEventLogs({ abi, eventName: 'Registered', logs: receipt.logs });
const agentId = ev.args.agentId.toString();
const tag = await verifyTx({ client: pub, hash });
const state = { agentId, registerTx: hash, tagged: tag };
fs.writeFileSync('state.json', JSON.stringify(state, (k, v) => typeof v === 'bigint' ? v.toString() : v, 2));
console.log('ERC-8004 agentId:', agentId);
console.log('Tag check:', JSON.stringify(tag, (k, v) => typeof v === 'bigint' ? v.toString() : v));
console.log('https://celoscan.io/tx/' + hash);
