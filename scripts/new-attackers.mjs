// Creates two attacker agent keys (same human, so they share one try budget) in .env.
import fs from 'node:fs';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
const env = fs.readFileSync('.env', 'utf8');
let add = '';
for (const v of ['ATTACKER_PRIVATE_KEY', 'ATTACKER2_PRIVATE_KEY']) {
  if (new RegExp(`^${v}=0x`, 'm').test(env)) { console.log(`${v} already set`); continue; }
  const k = generatePrivateKey();
  add += `${v}=${k}\n${v.replace('PRIVATE_KEY', 'ADDRESS')}=${privateKeyToAccount(k).address}\n`;
}
if (add) fs.appendFileSync('.env', '\n# Attacker agents (demo)\n' + add);
for (const line of fs.readFileSync('.env', 'utf8').split('\n')) if (/^ATTACKER2?_ADDRESS=/.test(line)) console.log(line);
