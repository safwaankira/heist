// Creates the sponsor wallet that pays 0.01 USDT for each browser try (capped at 0.30 USDT a day in src/web.mjs).
import fs from 'node:fs';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
const env = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '';
let key = (env.match(/^SPONSOR_PRIVATE_KEY=(0x[0-9a-fA-F]{64})/m) || [])[1];
if (!key) { key = generatePrivateKey(); fs.appendFileSync('.env', `${env.endsWith('\n') ? '' : '\n'}SPONSOR_PRIVATE_KEY=${key}\n`, { mode: 0o600 }); }
console.log('Sponsor wallet:', privateKeyToAccount(key).address);
