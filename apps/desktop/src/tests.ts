// Testing the items of a step: used by the agent process.
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  noCounts,
  REPEATS,
  runComparison,
  type ModelClient,
  type StepLog,
} from "@mane/core";
import type { ItemTest, MistakeRule, Trial } from "@mane/shared";
import { snapshotsOf } from "./turns.js";

/** The files of the steps being tested. Nothing here outlives its test. */
const testFilesDir = (dataDir: string) => join(dataDir, "test-files");

/** For the start of the app: what a sudden stop left there. */
export async function removeTestFiles(dataDir: string): Promise<void> {
  await rm(testFilesDir(dataDir), { recursive: true, force: true });
}

export interface TestFiles {
  filesAt: (snapshot: string) => Promise<string>;
  remove: () => Promise<void>;
}

/**
 * A folder for one test, made only if the model asks to read.
 * `inTurn` runs its work when nothing else uses the snapshots.
 */
export function testFiles(
  dataDir: string,
  sessionId: string,
  inTurn: (work: () => Promise<void>) => Promise<void>,
): TestFiles {
  const folder = join(testFilesDir(dataDir), randomUUID());
  return {
    async filesAt(snapshot) {
      await inTurn(async () => {
        const snapshots = await snapshotsOf(dataDir, sessionId);
        await snapshots.extract(snapshot, folder);
      });
      return folder;
    },
    remove: () => rm(folder, { recursive: true, force: true, maxRetries: 3 }),
  };
}

export interface SessionTestOptions {
  log: StepLog;
  sessionId: string;
  stepId: string;
  itemId: string;
  rule: MistakeRule;
  model: ModelClient;
  signal: AbortSignal;
  files: TestFiles;
  /** Problems the user can do nothing about. */
  logError: (message: string) => void;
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
  const { onChange, stepId, itemId, rule, signal, files, logError } = options;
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
    filesAt: files.filesAt,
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
    onSpent: ({ costUsd }) => {
      change((current) => ({
        ...current,
        costUsd: current.costUsd + costUsd,
      }));
    },
    onTrial: ({ group, outcome }: Trial) => {
      change((current) => ({
        ...current,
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
  const cleaned = run.finally(() =>
    // The next start of the app tries again.
    files.remove().catch((error: unknown) => {
      logError(`The files of a test were not removed: ${String(error)}`);
    }),
  );
  const ended = cleaned.then(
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
