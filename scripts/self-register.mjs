// Registers Heist's existing agent wallet with Self Agent ID on Celo mainnet (linked mode).
// Opens Self's QR page in your browser; scan it with the Self app (real passport/ID).
// Run from ~/heist:  node scripts/self-register.mjs [KEY_VAR]   (default AGENT_PRIVATE_KEY)
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { createPublicClient, http, pad } from 'viem';
import { celo } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import sdk from '@selfxyz/agent-sdk';
const { signRegistrationChallenge, buildAdvancedRegisterUserDataAscii, NETWORKS } = sdk;

const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('#') && l.includes('='))
  .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const state = fs.existsSync('state.json') ? JSON.parse(fs.readFileSync('state.json', 'utf8')) : {};

const REGISTRY = NETWORKS.mainnet.registryAddress; // 0xaC3DF9AB...55944
const CHAIN_ID = 42220;
const abi = [
  { type: 'function', name: 'agentNonces', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'getAgentId', stateMutability: 'view', inputs: [{ type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
];
const KEY_VAR = process.argv[2] || 'AGENT_PRIVATE_KEY';
if (!env[KEY_VAR]) throw new Error(`No ${KEY_VAR} in .env (run scripts/new-attackers.mjs first)`);
const agent = privateKeyToAccount(env[KEY_VAR]);
const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org') });
const key = pad(agent.address, { size: 32 });

const existing = await pub.readContract({ address: REGISTRY, abi, functionName: 'getAgentId', args: [key] });
if (existing > 0n) { done(existing); process.exit(0); }

// Human wallet that will own the soulbound agent NFT (your main wallet).
const human = '0x3fA92C59e7ADD64A3Bf1FB5BBbF32ee0758142bB'; // your main wallet
console.log('Agent:', agent.address, '\nOwner (human):', human);

const nonce = await pub.readContract({ address: REGISTRY, abi, functionName: 'agentNonces', args: [agent.address] });
const disclosures = { minimumAge: 18, ofac: false, nationality: false, name: false, date_of_birth: false, gender: false, issuing_state: false };
const signed = await signRegistrationChallenge(env[KEY_VAR], {
  humanIdentifier: human, chainId: CHAIN_ID, registryAddress: REGISTRY, nonce: Number(nonce),
});
const userDefinedData = buildAdvancedRegisterUserDataAscii({ agentAddress: agent.address, signature: signed.signature, disclosures });
const payload = {
  version: 1, operation: 'register', mode: 'linked', chainId: CHAIN_ID, registryAddress: REGISTRY,
  endpointType: 'celo', appName: 'Self Agent ID', scope: 'self-agent-id',
  humanIdentifier: human, disclosures, userDefinedData, expiresAt: Date.now() + 30 * 60 * 1000,
};
const url = 'https://agent-api.self.xyz/cli/register?payload=' + Buffer.from(JSON.stringify(payload)).toString('base64url');
console.log('\nOpening the Self QR page. Scan it with the Self app on your phone:\n' + url + '\n');
try { execSync(`open "${url}"`); } catch {}

console.log('Waiting for the proof to land on Celo (up to 20 min)...');
for (let i = 0; i < 240; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const id = await pub.readContract({ address: REGISTRY, abi, functionName: 'getAgentId', args: [key] }).catch(() => 0n);
  if (id > 0n) { done(id); process.exit(0); }
}
console.log('Timed out. Run the script again after scanning.');

function done(id) {
  state.selfAgentIds = { ...(state.selfAgentIds || {}), [KEY_VAR]: id.toString() };
  if (KEY_VAR === 'AGENT_PRIVATE_KEY') state.selfAgentId = id.toString();
  fs.writeFileSync('state.json', JSON.stringify(state, null, 2));
  console.log('\nSelf Agent ID:', id.toString());
  console.log('Judge check: https://agent-api.self.xyz/api/agent/info/42220/' + id.toString());
}
