import type {
  Comparison,
  Group,
  MistakeRule,
  Outcome,
  Step,
  Trial,
  Verdict,
} from "@mane/shared";
import * as z from "zod";
import { previewRequest } from "./context.js";
import { SPENDING_LIMITS, type SpendingLimits } from "./model/config.js";
import {
  parseModelResponse,
  type MessageRequest,
  type ModelClient,
  type ModelResponse,
} from "./model/model-client.js";
import { reachedLimit, usageOf, wouldPassLimit } from "./model/pricing.js";
import type { StepLog } from "./step-log.js";
import { editFileTool } from "./tools/edit-file.js";

/** How many times each request is repeated. */
export const REPEATS = 5;
/** How many more mistakes there must be with the item than without it. */
export const LEAST_DIFFERENCE = 4;
const AT_ONCE = 3;

export type Counts = Record<Outcome, number>;

/** The saved answer has no such mistake: there is nothing to look for. */
export class RuleNotMetError extends Error {
  override name = "RuleNotMetError";
}

/** The comparison was not started: it could cost more than what is left. */
export class SpendingLimitError extends Error {
  override name = "SpendingLimitError";
}

export interface ComparisonOptions {
  log: StepLog;
  sessionId: string;
  stepId: string;
  /** The item to switch off. A file is switched off with all its reads. */
  itemId: string;
  rule: MistakeRule;
  model: ModelClient;
  signal?: AbortSignal;
  limits?: SpendingLimits;
  /** Called once it is saved, before anything is sent. */
  onStart?: (comparison: Comparison) => void;
  /** Called after each answer is saved, in the order they arrive. */
  onTrial?: (trial: Trial) => void;
}

export interface ComparisonResult {
  counts: Record<Group, Counts>;
  verdict: Verdict;
}

/** Spaces do not count: the same code can be indented in another way. */
const squeeze = (text: string): string => text.replace(/\s+/g, " ").trim();

function textOf(rule: MistakeRule): string {
  const text = squeeze(rule.text);
  if (text === "") throw new Error("The rule has no text to look for");
  return text;
}

const writtenSchema = z.looseObject({ new_text: z.string() });

/** The code of a usable answer; empty if there is none to look at. */
function writtenCode(response: ModelResponse): string[] {
  // As in a turn, an answer that was cut off is not used.
  if (response.stop_reason !== "tool_use") return [];
  return response.content.flatMap((block) => {
    if (block.type !== "tool_use") return [];
    if (block.name !== editFileTool.definition.name) return [];
    const input = writtenSchema.safeParse(block.input);
    return input.success ? [squeeze(input.data.new_text)] : [];
  });
}

/** Without code in the saved answer, an item cannot be tested. */
export function wroteCode(step: Pick<Step, "status" | "response">): boolean {
  return (
    step.status === "done" &&
    writtenCode(parseModelResponse(step.response)).length > 0
  );
}

/** Looks only at the code the model wrote, never at what it says about it. */
export function outcomeOf(response: ModelResponse, rule: MistakeRule): Outcome {
  const text = textOf(rule);
  const written = writtenCode(response);
  if (written.length === 0) return "unusable";
  const present = written.some((code) => code.includes(text));
  return present === (rule.mistakeIf === "present") ? "mistake" : "no-mistake";
}

export const noCounts = (): Counts => ({
  mistake: 0,
  "no-mistake": 0,
  unusable: 0,
});

const total = (counts: Counts): number =>
  counts.mistake + counts["no-mistake"] + counts.unusable;

/**
 * The greatest difference that can still come out. Unusable answers always
 * count against it: a missing answer must not look like a mistake that went
 * away.
 */
function bestDifference({ with: on, without: off }: Record<Group, Counts>) {
  const mistakesWith = REPEATS - on["no-mistake"] - on.unusable;
  return mistakesWith - off.mistake - off.unusable;
}

/** What the counts say, once no more answers are needed. */
export function judge(counts: Record<Group, Counts>): Verdict {
  const { with: on, without: off } = counts;
  // Every answer without the item could have been a mistake, for all we know,
  // so all of them are needed.
  const complete = total(on) >= REPEATS && total(off) >= REPEATS;
  if (complete && bestDifference(counts) >= LEAST_DIFFERENCE) {
    return "probable-cause";
  }
  // Enough good answers to say that the mistake is rare.
  return REPEATS - on["no-mistake"] < LEAST_DIFFERENCE
    ? "not-repeated"
    : "inconclusive";
}

/**
 * About how much a comparison costs if it goes to the end, taking every answer
 * to be as long as the saved one.
 */
export function estimateComparison(step: Pick<Step, "usage">): number {
  if (!step.usage) throw new Error("The cost of the step is not known");
  return step.usage.costUsd * REPEATS * 2;
}

/**
 * Asks the same thing again, with an item and without it, and counts the
 * mistakes. Nothing is run: the files and the steps stay as they are. The
 * requests are saved before they are sent, the answers as they arrive.
 *
 * The answer saved in the step is not counted. It was chosen because it was
 * wrong, so it would make the mistake look more frequent than it is.
 *
 * A failed request stops everything and is thrown: fewer answers on one side
 * would not be a fair comparison.
 */
export async function runComparison(
  options: ComparisonOptions,
): Promise<ComparisonResult> {
  const { log, sessionId, stepId, itemId, rule, model, onTrial } = options;
  const limits = options.limits ?? SPENDING_LIMITS;
  // Everything is checked here: after this, every request costs money.
  options.signal?.throwIfAborted();
  textOf(rule);
  const session = log.getSession(sessionId);
  const step = log.getStep(stepId);
  if (!session || step?.sessionId !== sessionId) {
    throw new Error("Unknown step");
  }
  if (step.status !== "done") throw new Error("The step did not succeed");
  const item = step.items.find(({ id }) => id === itemId);
  if (!item) throw new Error(`Unknown item: ${itemId}`);
  if (item.state === "off") throw new Error("The item is already off");
  const without = previewRequest(step, [{ itemId, state: "off" }]);
  // It would pay to look for something that was not there.
  if (outcomeOf(parseModelResponse(step.response), rule) !== "mistake") {
    throw new RuleNotMetError("The saved answer has no such mistake");
  }
  // Stopping half way would mean paying without getting an answer.
  const expected = estimateComparison(step);
  const tooMuch = wouldPassLimit(log, sessionId, limits, expected);
  if (tooMuch !== null) throw new SpendingLimitError(tooMuch);

  const comparison = log.createComparison({
    sessionId,
    stepId,
    itemId,
    rule,
    // Exactly what was sent, not built again.
    requests: { with: step.request, without },
  });
  options.onStart?.(comparison);
  const counts = { with: noCounts(), without: noCounts() };
  const failed = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, failed.signal])
    : failed.signal;

  const repeat = async (group: Group) => {
    let started = 0;
    const worker = async () => {
      while (started < REPEATS && bestDifference(counts) >= LEAST_DIFFERENCE) {
        signal.throwIfAborted();
        // The expected cost is only a guess.
        const limit = reachedLimit(log, sessionId, limits);
        if (limit !== null) throw new Error(limit);
        started++;
        // Exactly the request that was saved.
        const request = comparison.requests[group] as MessageRequest;
        const response = await model.send(request, signal);
        const outcome = outcomeOf(response, rule);
        const trial = log.addTrial({
          comparisonId: comparison.id,
          group,
          response,
          usage: usageOf(session.model, response.usage),
          outcome,
        });
        counts[group][outcome]++;
        onTrial?.(trial);
      }
    };
    const workers = Array.from({ length: AT_ONCE }, () =>
      worker().catch((error: unknown) => {
        // The others stop too: their answers would not be used. Only the
        // first call has an effect, so the reason is the first failure.
        failed.abort(error);
      }),
    );
    // Waits for all of them, so that nothing goes on after the end.
    await Promise.all(workers);
    signal.throwIfAborted();
  };

  try {
    // First with the item: if the mistake does not come back, the rest is saved.
    await repeat("with");
    await repeat("without");
  } catch (error) {
    // The reason is that of the user only if nothing had failed before.
    const byUser =
      options.signal?.aborted === true && error === options.signal.reason;
    log.completeComparison(comparison.id, {
      status: byUser ? "cancelled" : "failed",
    });
    throw error;
  }
  const verdict = judge(counts);
  log.completeComparison(comparison.id, { status: "done", verdict });
  return { counts, verdict };
}
