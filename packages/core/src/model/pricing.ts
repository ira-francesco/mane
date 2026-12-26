import type { Usage } from "@mane/shared";
import type { StepLog } from "../step-log.js";
import { PRICES, type SpendingLimits } from "./config.js";
import type { ModelResponse } from "./model-client.js";

function count(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

/** Tokens and cost of one response. */
export function usageOf(model: string, usage: ModelResponse["usage"]): Usage {
  const price = PRICES[model];
  if (!price) throw new Error(`No price is known for the model ${model}`);

  // The app does not use prompt caching; if tokens show up anyway, they count.
  const inputTokens =
    usage.input_tokens +
    count(usage.cache_creation_input_tokens) +
    count(usage.cache_read_input_tokens);
  const rate = inputTokens > price.threshold ? price.long : price.base;
  const outputTokens = usage.output_tokens;
  const costUsd =
    (inputTokens * rate.input + outputTokens * rate.output) / 1_000_000;
  return { inputTokens, outputTokens, costUsd };
}

/** The message to show if a limit is reached, or `null` if a request may start. */
export function reachedLimit(
  log: StepLog,
  sessionId: string,
  limits: SpendingLimits,
  now = new Date(),
): string | null {
  if (log.totalCost({ sessionId }) >= limits.sessionUsd) {
    return `The spending limit of this session ($${limits.sessionUsd.toFixed(2)}) was reached.`;
  }
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  if (log.totalCost({ since: monthStart }) >= limits.monthUsd) {
    return `The monthly spending limit ($${limits.monthUsd.toFixed(2)}) was reached.`;
  }
  return null;
}
