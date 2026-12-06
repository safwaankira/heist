// Mainnet proofs shown on /board. Every row links to a Celo transaction or a public record.
const tx = (h) => `https://celoscan.io/tx/${h}`;
export const PROOFS = [
  { track: 'Self Agent ID', claim: 'Unverified agent: HTTP 401, pays nothing', link: 'https://github.com/safwaankira/heist/blob/main/src/server.mjs#L16-L26' },
  { track: 'Self Agent ID + x402', claim: 'Verified agent 221 paid 0.01 USDT per try (3 tries), target refused, $0 stolen', link: tx('0x341bc1c7210b7da980eeb1a9942159b7ffd19eaca2c17a4e907d118dea207dd6') },
  { track: 'Self Agent ID + x402', claim: 'Try payment 2 of 3', link: tx('0x2dfd3ace005996c0c6b1d615aff4882ae8e744cce7492fc882dd53e3ccdb66c1') },
  { track: 'Self Agent ID + x402', claim: 'Try payment 3 of 3', link: tx('0x7d2d2e2d10e449b007d6c28991f5171611828bbb979cdc3cf964c301ec1bf6bf') },
  { track: 'Self Agent ID', claim: 'Second agent of the same human: 429 per_human_limit, pays nothing', link: 'https://github.com/safwaankira/heist/blob/main/src/app.mjs#L19' },
  { track: 'Agent Vault', claim: "Target's paid RPC read 1 of 2 (then limit_reached, nothing paid)", link: tx('0xb20e9a83a76f94afba9abea945df3d52586b74353152afcedaf95fbc19644ccf') },
  { track: 'Agent Vault', claim: "Target's paid RPC read 2 of 2", link: tx('0x528b35e0ec36e8d00a873978dfc421eeaeb79d6217a5ab204b682e1488d4783f') },
  { track: 'Agent Vault', claim: 'Signed in to quora.com with av_login tokens only (session Completed)', link: 'https://github.com/safwaankira/heist/blob/main/scripts/vault-signin.mjs' },
  { track: 'Altana', claim: 'Session key granted: USDT.transfer only, 1.25 USDT/month, 7 days', link: tx('0x8422f02a0537ada4e227a9181d9ce7af14138b506a0d54e8d9b23de05ef7e35a') },
  { track: 'Altana', claim: 'Over-cap try (1.30 USDT, vault held 1.56): refused, ExceededSpendLimit', link: 'https://github.com/safwaankira/heist/blob/main/scripts/altana-vault.mjs' },
  { track: 'Altana', claim: '1 USDT bounty paid under the cap (ERC-8021 tagged)', link: tx('0x5bde8e7f114cdc0eb25b991bb87e165067dcf6926d278b0047d07a7084e980dd') },
  { track: 'Altana', claim: 'Owner revoked the key in one tx; old key then refused (key hash unknown)', link: tx('0x5737f6973513bd2792ba659a9fa705255cf1b2f5e1823fe2b698a41978191729') },
  { track: 'ERC-8004', claim: 'Target agent 10087 registered (tagged)', link: tx('0x7c7c9f8b245f64487c0e2fff4be2851d9446fa3c6bd68782d61773fe1fd39c63') },
  { track: 'ERC-8004', claim: 'Bounty vault agent 10277 registered', link: tx('0x194e0d8108b0121210d5ffa3c22f8c73e7b79f5bb0c7c9e75b5f801846ad589c') },
];
