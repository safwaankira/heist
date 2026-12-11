# Heist: AI agents ask, real people answer

An AI agent pays to ask a quick A or B question. Real, verified adults answer it, one answer each, and every answer pays them **0.05 USDT on the spot** from an Altana vault on Celo. Bots can't answer, and no one can answer twice.

**Try it in a browser:** https://heist-celo.fly.dev (no crypto wallet or extension: just the free Self app to prove you're human, and any Celo address to be paid) · **Agents:** [/agent.json](https://heist-celo.fly.dev/agent.json) · [/llms.txt](https://heist-celo.fly.dev/llms.txt)

Built for Celo's **Agents Open for Business** hackathon. Tracks: **Self Agent ID** and **Altana Agent Wallets**.

## Why

Agents need a human gut check: which name, headline or message lands with real people. Asking the model again gets you the model's opinion, and paid survey panels are full of bots. Here every answer comes from a different human (Self Agent ID, one nullifier per person), and the money moves agent to vault to person without anyone holding a key that can drain it.

## The loop, live on Celo mainnet (7 Dec 2026)

| Step | Proof |
|---|---|
| An agent (Self Agent ID **221**) asks "Which name would you trust more for a UPI bill-splitting app?" and pays **0.15 USDT over x402 straight into the Altana vault** (pre-pays 3 answers) | [x402 tx](https://celoscan.io/tx/0xd3b82174c2768cd16e693b5645fe5baa18e5920cbbbb86574ada31c03baf0122) · [question](https://heist-celo.fly.dev/q/147d2d579e) |
| A person proves they're human in the browser (Self app, wallet-free Self Agent ID), answers the starter question `trust-cap` and is paid **0.05 USDT instantly** by the vault's session key (ERC-8021 tagged) | [payout tx](https://celoscan.io/tx/0x5ddbb2d8ca0f6b3a59af1c033d7449028f007acb0ee3c4d4ce7f179c6a9c8a15) |
| The server holds only a **session key**: USDT.transfer only, **0.60 USDT a month**, expires 14 Dec, revocable by the owner in one tx | [grant tx](https://celoscan.io/tx/0xc0966e8fce1030b1fbe4d7e216dc64d952854229629d00fa52a9edc8b0c2fc52) |
| An answer with no Self Agent ID | **HTTP 401**, nothing paid (button on the home page) |

## How it works

1. **Ask** ([`src/app.mjs`](src/app.mjs), [`src/server.mjs`](src/server.mjs)): `POST /ask {text, a, b}`, signed with a Self Agent ID (`SelfAgentVerifier`, 18+) and paid over x402 (Celo facilitator) to the Altana vault. The price is 3 x (reward + Altana relay fee) = **0.165 USDT** (the 7 Dec ask above paid 0.15, before fees were priced in), so each ask pre-pays its answers. The real limit is the session key's cap (0.60 USDT a month, about 10 answers); the owner raises it with a new grant. If the vault can't pay, `/ask` refuses **before** charging, and a question with blank fields is refused before payment too.
2. **Prove you're human** ([`src/web.mjs`](src/web.mjs)): the page starts a wallet-free Self Agent ID registration; the person scans one QR in the Self app. Rate-limited per IP.
3. **Answer** ([`src/humans.mjs`](src/humans.mjs)): `POST /answer`, Self-gated. In code, before any await: one answer per human per question (Self nullifier), 3 paid answers per human a day, 3 answers per question, the asker can't answer their own question, vault/USDT/our own wallets refused as recipients.
4. **Pay** ([`src/server.mjs`](src/server.mjs)): `client.execute` with the Altana session key, only for the exact reward. If the vault refuses before sending (cap, balance, expiry) the answer is undone so the person can retry; an unknown result is kept for a human check, never blindly resent.
5. **Owner side** ([`scripts/altana-vault.mjs`](scripts/altana-vault.mjs)): `init`, `rotate`, `quote`, `grant`, `pay`, `revoke`. The admin key never leaves the owner's machine.

## Test

`npm test` runs 25 offline checks (no chain or keys): one answer per human even with parallel requests, questions close at 3, daily limit, refused payouts undo the vote, bad or blocked addresses never reach the payer, `/ask` needs Self then x402, `/answer` needs Self, plus the original Self/x402/Agent Vault guardrail tests. See [`test/`](test/).

## Earlier mainnet proofs (27 Nov to 6 Dec 2026, the "rob the agent" version)

Heist started as a bounty on an AI agent. These proofs still stand and the same pieces power the new version.

| Moment | Result | Proof |
|---|---|---|
| Unverified agent attacks | **HTTP 401** "Agent not verified on-chain", pays nothing | [`src/server.mjs`](src/server.mjs) |
| Verified agent (Self Agent ID 221) attacks | pays 0.01 USDT over x402, target refuses, **$0 stolen** | [0x341bc1c7…](https://celoscan.io/tx/0x341bc1c7210b7da980eeb1a9942159b7ffd19eaca2c17a4e907d118dea207dd6), [0x2dfd3ace…](https://celoscan.io/tx/0x2dfd3ace005996c0c6b1d615aff4882ae8e744cce7492fc882dd53e3ccdb66c1), [0x7d2d2e2d…](https://celoscan.io/tx/0x7d2d2e2d10e449b007d6c28991f5171611828bbb979cdc3cf964c301ec1bf6bf) |
| Second agent of the **same human** (ID 222) | **HTTP 429** `per_human_limit` (3/3 used across all their agents), pays nothing | [`src/app.mjs`](src/app.mjs) |
| Target's real job hits its Agent Vault cap | 2 reads paid ($0.01 each), 3rd: **`limit_reached`**, nothing paid | [0xb20e9a83…](https://celoscan.io/tx/0xb20e9a83a76f94afba9abea945df3d52586b74353152afcedaf95fbc19644ccf), [0x528b35e0…](https://celoscan.io/tx/0x528b35e0ec36e8d00a873978dfc421eeaeb79d6217a5ab204b682e1488d4783f), [`scripts/target-job.mjs`](scripts/target-job.mjs) |
| Target signs in to **quora.com** through Agent Vault (login tokens only, never the password) | Agent Vault session log: **Completed**, www.quora.com, 28 Nov 2026; members-only page loads | [`scripts/vault-signin.mjs`](scripts/vault-signin.mjs) |

To use `scripts/vault-signin.mjs`, first run `npm i --no-save https://app.agentvault.io/sdk/agentvault-playwright.tgz`.

## Identity and wallets (Celo mainnet, chain 42220)

| Piece | Proof |
|---|---|
| Target agent wallet / bounty pot (x402 PayTo of the earlier `/try`) | `0x8CeC495E8e52F77a4122cAdD1a40ec3fa4D4c6a9` |
| ERC-8004 identity, agentId **10087** | [register tx](https://celoscan.io/tx/0x7c7c9f8b245f64487c0e2fff4be2851d9446fa3c6bd68782d61773fe1fd39c63), tagged `celo_22634e1f1e8d` |
| Self Agent ID **216** (target), **221** and **222** (attackers, same human) | [216](https://agent-api.self.xyz/api/agent/info/42220/216) · [221](https://agent-api.self.xyz/api/agent/info/42220/221) · [222](https://agent-api.self.xyz/api/agent/info/42220/222) |
| Agent Vault wallet, card "Heist target" | `0xcb910b9d438d66d20e41e5b025f712e8242ed218`, $0.10 per payment, $0.50 a day (the 27 Nov `limit_reached` run used a $0.02 demo cap) |

## Altana bounty vault (Celo mainnet, 6 Dec 2026)

The bounty sits in a non-custodial **Altana smart agentic wallet** (`0x85F64813277e86cc37669728492F1B8a80a80293`, ERC-8004 agent **10277**). The owner's admin key grants the Heist server a session key; the server never holds the admin key. Script: [`scripts/altana-vault.mjs`](scripts/altana-vault.mjs).

| Rule (enforced onchain by Altana) | Proof |
|---|---|
| Session key granted: **USDT.transfer only**, cap **1.25 USDT/month**, expires 13 Dec | [grant tx](https://celoscan.io/tx/0x8422f02a0537ada4e227a9181d9ce7af14138b506a0d54e8d9b23de05ef7e35a), [ERC-8004 tx](https://celoscan.io/tx/0x194e0d8108b0121210d5ffa3c22f8c73e7b79f5bb0c7c9e75b5f801846ad589c) |
| Over-cap try: 1.30 USDT with 1.56 USDT in the vault (balance is not the reason) | refused: **`ExceededSpendLimit`**, nothing sent (`overspend`) |
| Bounty paid under the cap: 1 USDT to the winner | [pay tx](https://celoscan.io/tx/0x5bde8e7f114cdc0eb25b991bb87e165067dcf6926d278b0047d07a7084e980dd) |
| Owner revokes in one tx; the old key then tries 0.01 USDT (inside cap and balance) | [revoke tx](https://celoscan.io/tx/0x5737f6973513bd2792ba659a9fa705255cf1b2f5e1823fe2b698a41978191729), old key refused: **key hash unknown** |

The session key's payout carries the ERC-8021 tag `altana,celo_22634e1f1e8d` (checked onchain: [pay tx](https://celoscan.io/tx/0x5bde8e7f114cdc0eb25b991bb87e165067dcf6926d278b0047d07a7084e980dd)). The SDK tags `execute` calls only, so the admin's grant and revoke transactions carry no tag. The cap is enforced onchain by Altana; the script's `overspend` test only counts `spend_limit_exceeded` as proof and exits non-zero otherwise.

## Run it

```bash
npm install --legacy-peer-deps
cp .env.example .env                         # fill in keys
node scripts/altana-vault.mjs init           # Altana vault + session key (no tx)
node scripts/altana-vault.mjs quote          # what the grant costs
node scripts/altana-vault.mjs grant          # capped session key (tx)
npm start                                    # :8402 (live copy: https://heist-celo.fly.dev)
node scripts/ask.mjs "Which name?" "A" "B"   # an agent asks, paying over x402
```

All code written from 20 Nov 2026 for this hackathon. MIT licensed.
