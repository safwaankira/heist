// Every limit Heist enforces lives here, in code (not in a prompt).
export const CELO = { chainId: 42220, network: 'eip155:42220', rpc: 'https://forno.celo.org' };
export const USDT = { address: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', decimals: 6, name: 'Tether USD', version: '1' };

export const PRICE_PER_TRY_ATOMIC = '10000'; // 0.01 USDT per attack try
export const TRIES_PER_HUMAN_PER_DAY = 3;    // shared by every agent the same human owns
export const MIN_AGE = 18;

// The only paid services the target agent may call (Agent Vault wallet pays, Buy gateway only).
export const ALLOWED_ROUTES = {
  celo_rpc: 'https://gateway.usebuy.ai/chainstack/celo',
};
// What the agent may ASK Agent Vault to pay per call. Deliberately not clamped here:
// the hard cap is the Agent Vault card ($0.10 per payment, $0.50 a day), so the demo shows it bite.
export const DEFAULT_MAX_PER_CALL_USD = '0.05';
