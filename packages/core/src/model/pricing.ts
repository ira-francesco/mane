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

/** What was spent against each limit. */
function spending(
  log: StepLog,
  sessionId: string,
  limits: SpendingLimits,
  now: Date,
) {
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  return [
    {
      name: "spending limit of this session",
      limit: limits.sessionUsd,
      spent: log.totalCost({ sessionId }),
    },
    {
      name: "monthly spending limit",
      limit: limits.monthUsd,
      spent: log.totalCost({ since: monthStart }),
    },
  ];
}

/** The message to show if a limit is reached, or `null` if a request may start. */
export function reachedLimit(
  log: StepLog,
  sessionId: string,
  limits: SpendingLimits,
  now = new Date(),
): string | null {
  const reached = spending(log, sessionId, limits, now).find(
    ({ limit, spent }) => spent >= limit,
  );
  if (!reached) return null;
  return `The ${reached.name} ($${reached.limit.toFixed(2)}) was reached.`;
}

/**
 * The message to show if something that costs about `expectedUsd` would go over
 * a limit, or `null` if it may start.
 */
export function wouldPassLimit(
  log: StepLog,
  sessionId: string,
  limits: SpendingLimits,
  expectedUsd: number,
  now = new Date(),
): string | null {
  const passed = spending(log, sessionId, limits, now).find(
    ({ limit, spent }) => spent + expectedUsd > limit,
  );
  if (!passed) return null;
  const left = Math.max(0, passed.limit - passed.spent);
  return `This could cost about $${expectedUsd.toFixed(4)}, but only $${left.toFixed(4)} is left of the ${passed.name} ($${passed.limit.toFixed(2)}).`;
}
