// Send every Heist wallet's USDT and CELO back to one address of yours.
//   node scripts/sweep.mjs <your 0x address>          # dry run: shows exactly what would move
//   node scripts/sweep.mjs <your 0x address> --send   # does it
// Wallets: the Altana vault (admin key), the target/payTo wallet, the sponsor wallet and agent 221.
// Wallets with USDT but no CELO get 0.02 CELO for gas from the target wallet first.
import { createPublicClient, createWalletClient, http, erc20Abi, formatUnits, parseEther, isAddress, getAddress } from 'viem';
import { celo } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import { env } from '../src/env.mjs';
import { USDT } from '../src/config.mjs';

const [dest, flag] = process.argv.slice(2);
if (!dest || !isAddress(dest)) { console.log('Usage: node scripts/sweep.mjs <0x address> [--send]'); process.exit(1); }
const TO = getAddress(dest), SEND = flag === '--send';
const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org') });
const W = [['Altana vault', 'ALTANA_ADMIN_PRIVATE_KEY'], ['target/payTo', 'AGENT_PRIVATE_KEY'], ['sponsor', 'SPONSOR_PRIVATE_KEY'], ['agent 221', 'ATTACKER_PRIVATE_KEY']]
  .filter(([, k]) => env[k]).map(([name, k]) => { const account = privateKeyToAccount(env[k]); return { name, account, w: createWalletClient({ account, chain: celo, transport: http('https://forno.celo.org') }) }; });
if (W.some((x) => x.account.address === TO)) { console.log('Refused: destination is one of the Heist wallets'); process.exit(1); }
const usdt = (a) => pub.readContract({ address: USDT.address, abi: erc20Abi, functionName: 'balanceOf', args: [a] });
const GAS_TOPUP = parseEther('0.02');
const fmt = (u, c) => `${formatUnits(u, 6)} USDT, ${formatUnits(c, 18)} CELO`;

console.log(`${SEND ? 'SENDING' : 'DRY RUN'} to ${TO}`);
for (const x of W) { x.u = await usdt(x.account.address); x.c = await pub.getBalance({ address: x.account.address }); console.log(`  ${x.name.padEnd(13)} ${x.account.address}  ${fmt(x.u, x.c)}`); }
const funder = W.find((x) => x.name === 'target/payTo');
const wait = (h) => pub.waitForTransactionReceipt({ hash: h }).then((r) => { if (r.status !== 'success') throw new Error(`failed ${h}`); console.log(`    ok https://celoscan.io/tx/${h}`); });

// 1. gas for USDT-only wallets
for (const x of W) if (x.u > 0n && x.c < GAS_TOPUP / 2n && x !== funder) {
  console.log(`  gas: 0.02 CELO from target/payTo to ${x.name}`);
  if (SEND) { await wait(await funder.w.sendTransaction({ to: x.account.address, value: GAS_TOPUP })); x.c += GAS_TOPUP; funder.c -= GAS_TOPUP; }
}
// 2. all USDT
for (const x of W) if (x.u > 0n) {
  console.log(`  ${x.name}: ${formatUnits(x.u, 6)} USDT -> you`);
  if (SEND) await wait(await x.w.writeContract({ address: USDT.address, abi: erc20Abi, functionName: 'transfer', args: [TO, x.u] }));
}
// 3. all CELO, minus that wallet's own gas for the send
const fees = await pub.estimateFeesPerGas();
for (const x of W) {
  const bal = SEND ? await pub.getBalance({ address: x.account.address }) : x.c;
  const gas = 21000n * fees.maxFeePerGas * 2n; // headroom: refunded unused fee stays behind as dust
  if (bal <= gas * 2n) continue;
  console.log(`  ${x.name}: ${formatUnits(bal - gas, 18)} CELO -> you`);
  if (SEND) await wait(await x.w.sendTransaction({ to: TO, value: bal - gas, gas: 21000n, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas }));
}
console.log(SEND ? 'Done.' : 'Dry run only. Add --send to move it.');
