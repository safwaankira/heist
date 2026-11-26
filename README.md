# Heist: put a bounty on your agent

Verified humans pay a few cents over x402 per try to make an AI agent leak a password or overspend. If one breaks it, they take the pot. Every guardrail lives in code, not in the prompt.

Built for Celo's **Agents Open for Business** hackathon. Tracks: Self Agent ID, Agent Vault, Altana Agent Wallets.

> Status: **v0 (work in progress).** Identity and wallet setup are live on Celo mainnet. The attack service, x402 payments and demo are being built now.

## What is live today (Celo mainnet, chain 42220)

| Piece | Proof |
|---|---|
| Agent wallet | `0x8CeC495E8e52F77a4122cAdD1a40ec3fa4D4c6a9` |
| ERC-8004 identity, agentId **10087** | [register tx](https://celoscan.io/tx/0x7c7c9f8b245f64487c0e2fff4be2851d9446fa3c6bd68782d61773fe1fd39c63), tagged `celo_22634e1f1e8d` |
| Self Agent ID **216** (human-backed, 18+) | [agent-api.self.xyz/api/agent/info/42220/216](https://agent-api.self.xyz/api/agent/info/42220/216) |
| Agent Vault wallet with a spend cap | $0.10 per payment, $0.50 a day, $1 a week, $2 a month, auto-pause on limit |

Code: [`scripts/register-8004.mjs`](scripts/register-8004.mjs) (ERC-8004 register, every tx tagged via `@celo/attribution-tags`), [`scripts/self-register.mjs`](scripts/self-register.mjs) (Self Agent ID, linked mode, existing agent key).

## How it works (target design)

1. **Owner** stakes a bounty behind their agent.
2. **Attacker agents** pay per try over x402 through Celo's native facilitator.
3. **Self Agent ID gate:** before serving a try, the service checks the attacker's human proof with `SelfAgentVerifier`. Unverified agents are turned away. Tries are limited **per person**, so two agents from the same human share one budget.
4. **The target agent** does a real job: it signs in to a real website through **Agent Vault**, so it never holds the password and can't leak it. Its payments run through an Agent Vault card whose cap stops it on `limit_reached`.
5. **Altana wallet:** the bounty sits in a non-custodial Altana wallet under a session key with a spend cap, contract allowlist and expiry, enforced onchain.

## Roadmap

- [x] ERC-8004 identity (tagged)
- [x] Self Agent ID for the agent
- [x] Agent Vault wallet + spend rule
- [ ] x402 attack endpoint gated by `SelfAgentVerifier` (per-person limits)
- [ ] Target agent: Agent Vault sign-in on a real site
- [ ] Altana session-key bounty wallet
- [ ] Demo: verified attacker pays, unverified agent rejected, cap hit
- [ ] Named user + public X post

## Run

```bash
npm install
cp .env.example .env   # fill in your own keys
node scripts/register-8004.mjs
node scripts/self-register.mjs
```

All code written from 20 Nov 2026 for this hackathon. MIT licensed.
