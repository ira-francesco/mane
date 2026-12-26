// The model, its prices and the spending limits live here.
export const MODEL = "claude-haiku-5-5";
export const MAX_TOKENS = 16_000;

/** Dollars per million tokens. A request over the threshold pays the higher rate. */
export interface ModelPrice {
  threshold: number;
  base: { input: number; output: number };
  long: { input: number; output: number };
}

// From https://platform.claude.com/docs/en/about-claude/pricing (2026-12-26).
export const PRICES: Readonly<Record<string, ModelPrice>> = {
  [MODEL]: {
    threshold: 100_000,
    base: { input: 0.1, output: 0.5 },
    long: { input: 0.5, output: 2.5 },
  },
};

export interface SpendingLimits {
  sessionUsd: number;
  monthUsd: number;
}

export const SPENDING_LIMITS: SpendingLimits = {
  sessionUsd: 0.5,
  monthUsd: 10,
};
