// Testing the items of a step: used by the agent process.
import {
  noCounts,
  REPEATS,
  runComparison,
  type ModelClient,
  type StepLog,
} from "@mane/core";
import type { ItemTest, MistakeRule, Trial } from "@mane/shared";

export interface SessionTestOptions {
  log: StepLog;
  sessionId: string;
  stepId: string;
  itemId: string;
  rule: MistakeRule;
  model: ModelClient;
  signal: AbortSignal;
  /** Called after every answer, and when the test ends. */
  onChange: (test: ItemTest) => void;
}

export interface StartedTest {
  test: ItemTest;
  /** Never rejects: problems end the test. */
  ended: Promise<void>;
}

/** Rejects if the test cannot start. Nothing was sent, then. */
export async function startSessionTest(
  options: SessionTestOptions,
): Promise<StartedTest> {
  const { onChange, stepId, itemId, rule, signal } = options;
  const { promise: started, resolve: start } =
    Promise.withResolvers<ItemTest>();
  let test: ItemTest | null = null;
  const change = (update: (current: ItemTest) => ItemTest) => {
    if (!test) return;
    test = update(test);
    onChange(test);
  };

  const run = runComparison({
    ...options,
    onStart: ({ id }) => {
      test = {
        id,
        stepId,
        itemId,
        rule,
        status: "pending",
        verdict: null,
        repeats: REPEATS,
        counts: { with: noCounts(), without: noCounts() },
        costUsd: 0,
        message: "",
      };
      start(test);
    },
    onTrial: ({ group, outcome, usage }: Trial) => {
      change((current) => ({
        ...current,
        costUsd: current.costUsd + usage.costUsd,
        counts: {
          ...current.counts,
          [group]: {
            ...current.counts[group],
            [outcome]: current.counts[group][outcome] + 1,
          },
        },
      }));
    },
  });
  const ended = run.then(
    ({ verdict }) => {
      change((current) => ({ ...current, status: "done", verdict }));
    },
    (error: unknown) => {
      const byUser = signal.aborted && error === signal.reason;
      change((current) => ({
        ...current,
        status: byUser ? "cancelled" : "failed",
        message: byUser
          ? ""
          : error instanceof Error
            ? error.message
            : String(error),
      }));
    },
  );
  // If it cannot start, `run` is the first to settle.
  await Promise.race([started, run]);
  return { test: await started, ended };
}
