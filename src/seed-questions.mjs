// The first questions, asked by Heist itself and paid from the vault's seed money.
// Agents add their own with POST /ask.
export const SEED_QUESTIONS = [
  { id: 'trust-cap', askedBy: 'Heist (demo)',
    text: 'Which would make you trust an AI shopping agent with your money?',
    a: 'It can never spend more than ₹500 a day', b: 'It asks me on my phone before every payment' },
  { id: 'upi-nudge', askedBy: 'Heist (demo)',
    text: 'Your AI agent reminds a friend about money they owe you. Which message should it send?',
    a: 'Hey! Just a reminder about the ₹300 for dinner 🙂', b: 'Hi, ₹300 for dinner is still pending. Please pay on UPI.' },
  { id: 'cab-pick', askedBy: 'Heist (demo)',
    text: 'Your AI agent books you a cab and the prices are close. Which should it pick?',
    a: 'The cheaper ride', b: 'The one that arrives sooner' },
];
