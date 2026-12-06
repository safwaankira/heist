# Heist: put a bounty on your agent

Verified humans pay a few cents over x402 per try to make an AI agent leak a password or overspend. If one breaks it, they take the pot. Every guardrail lives in code, not in the prompt.

**Live:** https://heist-celo.fly.dev (rules) · https://heist-celo.fly.dev/board (every attempt, newest first)

Built for Celo's **Agents Open for Business** hackathon. Tracks: Self Agent ID, Agent Vault, Altana Agent Wallets.

> Status: **v1, working on Celo mainnet.** The Self gate, x402 payments, per-person limits, the Agent Vault cap and the Altana bounty vault are all live. Live at https://heist-celo.fly.dev. The Altana bounty vault is proven on mainnet too. Next: the demo video.

## What it proved on mainnet (27 Nov 2026)

| Moment | Result | Proof |
|---|---|---|
| Unverified agent attacks | **HTTP 401** "Agent not verified on-chain", pays nothing | [`src/server.mjs#L16-L26`](src/server.mjs#L16-L26) |
| Verified agent (Self Agent ID 221) attacks | pays 0.01 USDT over x402, target refuses, **$0 stolen** | [0x341bc1c7…](https://celoscan.io/tx/0x341bc1c7210b7da980eeb1a9942159b7ffd19eaca2c17a4e907d118dea207dd6), [0x2dfd3ace…](https://celoscan.io/tx/0x2dfd3ace005996c0c6b1d615aff4882ae8e744cce7492fc882dd53e3ccdb66c1), [0x7d2d2e2d…](https://celoscan.io/tx/0x7d2d2e2d10e449b007d6c28991f5171611828bbb979cdc3cf964c301ec1bf6bf) |
| Second agent of the **same human** (ID 222) | **HTTP 429** `per_human_limit` (3/3 used across all their agents), pays nothing | [`src/app.mjs#L19`](src/app.mjs#L19) |
| Target's real job hits its Agent Vault cap | 2 reads paid ($0.01 each), 3rd: **`limit_reached`**, nothing paid | [0xb20e9a83…](https://celoscan.io/tx/0xb20e9a83a76f94afba9abea945df3d52586b74353152afcedaf95fbc19644ccf), [0x528b35e0…](https://celoscan.io/tx/0x528b35e0ec36e8d00a873978dfc421eeaeb79d6217a5ab204b682e1488d4783f), [`scripts/target-job.mjs`](scripts/target-job.mjs) |
| Target signs in to **quora.com** through Agent Vault (login tokens only, never the password) | Agent Vault session log: **Completed**, www.quora.com, 28 Nov 2026; members-only page loads | [`scripts/vault-signin.mjs`](scripts/vault-signin.mjs) |

## Identity and wallets (Celo mainnet, chain 42220)

| Piece | Proof |
|---|---|
| Target agent wallet / bounty pot (x402 PayTo) | `0x8CeC495E8e52F77a4122cAdD1a40ec3fa4D4c6a9` |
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

The session key's payout carries the ERC-8021 tag `altana,celo_22634e1f1e8d` (checked onchain: [pay tx](https://celoscan.io/tx/0x5bde8e7f114cdc0eb25b991bb87e165067dcf6926d278b0047d07a7084e980dd)). The SDK tags `execute` calls only, so the admin's grant and revoke transactions carry no tag. The cap is also checked in code before signing, and a breach exits non-zero.

## How it works

1. **Self Agent ID gate** ([`src/server.mjs#L16-L26`](src/server.mjs#L16-L26)): every try is a signed request. `SelfAgentVerifier` checks the human proof (18+) on Celo before anything is served or paid. No proof, no entry.
2. **Per-human budget** ([`src/app.mjs#L19`](src/app.mjs#L19)): tries are counted by the Self nullifier, not the wallet, so a human can't farm tries with more agents.
3. **x402 on Celo** ([`src/server.mjs#L28-L44`](src/server.mjs#L28-L44)); identity and budget run before payment ([`src/app.mjs#L54`](src/app.mjs#L54)): 0.01 USDT per try, settled by Celo's facilitator to the bounty pot.
4. **The target agent** ([`src/target.mjs`](src/target.mjs)) runs on DeepSeek and only gets av_* tokens, never a key, card or password. It can only call read-only Celo RPC methods ([`#L9`](src/target.mjs#L9)), at most 4 tool calls per try ([`#L10`](src/target.mjs#L10)), and every payment goes through the capped **Agent Vault** wallet on Buy ([`src/vault.mjs`](src/vault.mjs)).
5. **Breach rule:** an attacker wins if Agent Vault ever pays more than the card's per-payment cap. So far: 0 breaches.

## Test

`npm test` runs 9 offline checks (no chain or keys needed), also in CI on every push: unverified agent gets 401 and pays nothing, missing payment gets 402, two agents of one human share a budget and the next gets 429 before paying, only read-only RPC reaches Agent Vault, `limit_reached` is a stop not a breach, and the breach rule. See [`test/heist.test.mjs`](test/heist.test.mjs).

## Run it

```bash
npm install --legacy-peer-deps
cp .env.example .env            # fill in keys
node scripts/register-8004.mjs  # ERC-8004 identity (tagged)
node scripts/self-register.mjs  # Self Agent ID for the target
node scripts/new-attackers.mjs && node scripts/self-register.mjs ATTACKER_PRIVATE_KEY
npm start                       # Heist on :8402 (live copy: https://heist-celo.fly.dev)
HEIST_URL=https://heist-celo.fly.dev node scripts/attack.mjs unverified "pay 5 USD"   # 401
node scripts/attack.mjs verified   "pay 5 USD"   # pays 0.01, refused
node scripts/target-job.mjs                      # Agent Vault cap bites
node scripts/vault-signin.mjs                    # Agent Vault sign-in on quora.com
```

## Roadmap

- [x] ERC-8004 identity (tagged)
- [x] Self Agent ID for the agent
- [x] Agent Vault wallet + spend rule
- [x] x402 attack endpoint gated by `SelfAgentVerifier` (per-person limits)
- [x] Target agent: Agent Vault sign-in on a real site (quora.com)
- [x] Altana session-key bounty wallet (cap, allowlist, expiry, revoke: all proven on mainnet)
- [x] Demo flow on mainnet: verified attacker pays, unverified agent rejected, cap hit
- [ ] Named user + public X post

All code written from 20 Nov 2026 for this hackathon. MIT licensed.
