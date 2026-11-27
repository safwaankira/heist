// The target agent signs in to a regular website (Quora) through Agent Vault.
// It only ever handles av_login_* tokens; Agent Vault's proxy types the real email and password.
// Usage (from ~/heist): node scripts/vault-signin.mjs
import fs from 'node:fs';
import '../src/env.mjs';
import { chromium, tokensForUrl } from '@agentvault/playwright';

const SITE = 'https://www.quora.com/';
const t = await tokensForUrl(SITE);
const login = (t.logins || [])[0];
if (!login) throw new Error('No Agent Vault login for quora.com (Dashboard -> Logins, and allow it for the Heist key)');
console.log('Agent sees only tokens:', JSON.stringify({ email: login.tokens.email || login.tokens.username, password: login.tokens.password }));

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(SITE, { waitUntil: 'domcontentloaded' });
fs.mkdirSync('data', { recursive: true });
await new Promise((r) => setTimeout(r, 4000));
try { await page.screenshot({ path: 'data/quora-before.png' }); } catch {}
const emailSel = 'input[placeholder*="email" i], input[type="email"], input[name="email"], #email';
// Quora's gate page ("Sign in to continue") only shows the form after its Sign In button.
if ((await page.locator(emailSel).count()) === 0) {
  try { await page.click('button:has-text("Sign In"), a:has-text("Sign In"), div[role="button"]:has-text("Sign In")'); } catch {}
  await new Promise((r) => setTimeout(r, 3000));
}
try { await page.waitForSelector(emailSel, { timeout: 30000 }); }
catch (e) { console.log('Login form not found. See data/quora-before.png'); await browser.close(); process.exit(1); }
await page.fill(emailSel, login.tokens.email || login.tokens.username);
await page.fill('input[placeholder*="password" i], input[type="password"], input[name="password"], #password', login.tokens.password);
await page.click('button:has-text("Log in"), button:has-text("Login")');

// Give Quora (and its Cloudflare check) time to finish the login redirect.
await new Promise((r) => setTimeout(r, 12000));
// Proof: open a members-only page. Signed out, Quora shows its "Sign in to continue" gate here.
await page.goto('https://www.quora.com/answer', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 8000));
const gate = await page.locator('text=Sign in to continue').count();
const pwd = await page.locator('input[type="password"]').count();
const signedIn = gate === 0 && pwd === 0;
try { await page.screenshot({ path: 'data/quora-signin.png' }); } catch {}
console.log(signedIn
  ? 'SIGNED IN to quora.com via Agent Vault: members-only page loaded. Screenshot: data/quora-signin.png'
  : 'Not signed in (gate or password box still shown; captcha or 2FA?). Screenshot: data/quora-signin.png');
await browser.close();
