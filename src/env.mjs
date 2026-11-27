// Loads ~/heist/.env without printing secrets.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(ROOT, '.env');
if (fs.existsSync(file)) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const k = line.slice(0, line.indexOf('=')).trim();
    const v = line.slice(line.indexOf('=') + 1).trim();
    if (!(k in process.env)) process.env[k] = v;
  }
}
export const env = process.env;
export const need = (k) => {
  if (!env[k] || env[k].startsWith('PASTE')) throw new Error(`Missing ${k} in .env`);
  return env[k];
};
