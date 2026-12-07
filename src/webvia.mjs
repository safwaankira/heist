// A per-process secret the browser front door sends as x-heist-via, so outside callers
// can't label their own tries as 'browser (Heist paid the try)' on the board.
import crypto from 'node:crypto';
export const WEB_VIA_TOKEN = crypto.randomBytes(16).toString('hex');
