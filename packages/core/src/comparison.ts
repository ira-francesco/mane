import type { Step } from "@mane/shared";
import * as z from "zod";
import { previewRequest } from "./context.js";
import type {
  MessageRequest,
  ModelClient,
  ModelResponse,
} from "./model/model-client.js";
import { editFileTool } from "./tools/edit-file.js";

/** How many times each request is repeated. */
export const REPEATS = 5;
/** How many more mistakes there must be with the item than without it. */
export const LEAST_DIFFERENCE = 4;
const AT_ONCE = 3;

/** What the user calls a mistake: code that has, or has not, a text. */
export interface MistakeRule {
  text: string;
  mistakeIf: "present" | "missing";
}

export type Outcome =
  | "mistake"
  | "no-mistake"
  /** The answer holds no code to look at, or it was cut off. */
  | "unusable";

/** `with` is the request of the step as it was, `without` has the item off. */
export type Group = "with" | "without";

export type Counts = Record<Outcome, number>;

export type Verdict =
  | "probable-cause"
  /** Too few mistakes even with the item: there is nothing to explain. */
  | "not-repeated"
  | "inconclusive";

export interface Trial {
  group: Group;
  request: MessageRequest;
  response: ModelResponse;
  outcome: Outcome;
}

export interface ComparisonOptions {
  step: Pick<Step, "items" | "request" | "status">;
  /** The item to switch off. A file is switched off with all its reads. */
  itemId: string;
  rule: MistakeRule;
  model: ModelClient;
  signal?: AbortSignal;
  /** Called after each answer, in the order they arrive. */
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

/** Looks only at the code the model wrote, never at what it says about it. */
export function outcomeOf(response: ModelResponse, rule: MistakeRule): Outcome {
  const text = textOf(rule);
  // As in a turn, an answer that was cut off is not used.
  if (response.stop_reason !== "tool_use") return "unusable";
  const written = response.content.flatMap((block) => {
    if (block.type !== "tool_use") return [];
    if (block.name !== editFileTool.definition.name) return [];
    const input = writtenSchema.safeParse(block.input);
    return input.success ? [squeeze(input.data.new_text)] : [];
  });
  if (written.length === 0) return "unusable";
  const present = written.some((code) => code.includes(text));
  return present === (rule.mistakeIf === "present") ? "mistake" : "no-mistake";
}

const noCounts = (): Counts => ({ mistake: 0, "no-mistake": 0, unusable: 0 });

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
 * Asks the same thing again, with an item and without it, and counts the
 * mistakes. Nothing is run: the files and the steps stay as they are.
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
  const { step, itemId, rule, model, onTrial } = options;
  // Everything is checked here: after this, every request costs money.
  textOf(rule);
  if (step.status !== "done") throw new Error("The step did not succeed");
  const item = step.items.find(({ id }) => id === itemId);
  if (!item) throw new Error(`Unknown item: ${itemId}`);
  if (item.state === "off") throw new Error("The item is already off");

  const requests: Record<Group, MessageRequest> = {
    // Exactly what was sent, not built again.
    with: step.request as MessageRequest,
    without: previewRequest(step, [{ itemId, state: "off" }]),
  };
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
        started++;
        const request = requests[group];
        const response = await model.send(request, signal);
        const outcome = outcomeOf(response, rule);
        counts[group][outcome]++;
        onTrial?.({ group, request, response, outcome });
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

  // First with the item: if the mistake does not come back, the rest is saved.
  await repeat("with");
  await repeat("without");
  return { counts, verdict: judge(counts) };
}
