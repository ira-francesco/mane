// The guide example with its item put to the test. The turn is played from the
// answers already saved, up to the step with the mistake; only the repetitions
// are new. `record-test-main.ts` asks the real model, which costs money.
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import type { MistakeRule } from "@mane/shared";
import * as z from "zod";
import { runTurn } from "./agent/run-turn.js";
import {
  estimateComparison,
  MOST_REQUESTS,
  runComparison,
  type ComparisonResult,
} from "./comparison.js";
import { FakeModelClient } from "./model/fake-model-client.js";
import type {
  MessageRequest,
  ModelClient,
  ModelResponse,
} from "./model/model-client.js";
import { openExample } from "./record.js";

/** The turn played again counts too: what is really spent stays below. */
export const TEST_LIMITS = { sessionUsd: 0.02, monthUsd: 0.02 };

/** Decided before asking: the text of the same mistake in phase 0. */
export const TEST_RULE: MistakeRule = {
  text: "return null",
  mistakeIf: "present",
};

/** What is needed of `recordings/invoices.json`. */
export const savedExampleSchema = z.looseObject({
  project: z.record(z.string(), z.string()),
  message: z.string(),
  restart: z.strictObject({
    step: z.int().positive(),
    without: z.string(),
  }),
  responses: z.array(z.unknown()),
});
export type SavedExample = z.infer<typeof savedExampleSchema>;

/**
 * Tells which request an answer belongs to. The repetitions go a few at a time,
 * so the order in which they ask is not always the same.
 */
export function messagesKey({ messages }: Pick<MessageRequest, "messages">) {
  return createHash("sha256").update(JSON.stringify(messages)).digest("hex");
}

export interface TestAnswer {
  /** The `messagesKey` of its request. */
  request: string;
  response: Pick<ModelResponse, "content" | "stop_reason" | "usage">;
}

export interface TestRecording {
  rule: MistakeRule;
  /** `null` if it stopped before the end. */
  result: ComparisonResult | null;
  /** Why it stopped; empty otherwise. */
  problem: string;
  /** As they arrived. */
  answers: TestAnswer[];
  costUsd: number;
}

export interface TestPlan {
  requests: number;
  /** About the most it can cost. */
  costUsd: number;
}

/**
 * Tests the item once, in `base`, an empty folder. Without a model it only
 * tells what it would take. The answers are given whatever the outcome, since
 * they were paid for.
 */
export async function recordTest(
  model: ModelClient | null,
  base: string,
  saved: SavedExample,
): Promise<{ plan: TestPlan; recording: TestRecording | null }> {
  const { workTree, snapshots, log, sessionId } = await openExample(
    base,
    saved.project,
  );
  try {
    await runTurn({
      sessionId,
      log,
      snapshots,
      workTree,
      message: saved.message,
      model: new FakeModelClient(saved.responses),
      limits: TEST_LIMITS,
      maxSteps: saved.restart.step,
    });
    const step = log.listSteps(sessionId)[saved.restart.step - 1];
    const item = step?.items.find(
      ({ kind, source }) => kind === "file" && source === saved.restart.without,
    );
    if (!step || !item) {
      throw new Error("The saved answers do not lead to the item to test");
    }
    const plan = {
      requests: MOST_REQUESTS,
      costUsd: estimateComparison(step),
    };
    if (!model) return { plan, recording: null };

    const recording: TestRecording = {
      rule: TEST_RULE,
      result: null,
      problem: "",
      answers: [],
      costUsd: 0,
    };
    try {
      recording.result = await runComparison({
        log,
        sessionId,
        stepId: step.id,
        itemId: item.id,
        rule: TEST_RULE,
        limits: TEST_LIMITS,
        model: {
          async send(request, signal) {
            const response = await model.send(request, signal);
            const { content, stop_reason, usage } = response;
            recording.answers.push({
              request: messagesKey(request),
              response: structuredClone({ content, stop_reason, usage }),
            });
            return response;
          },
        },
        filesAt: async (snapshot) => {
          const folder = join(base, `files-${randomUUID()}`);
          await snapshots.extract(snapshot, folder);
          return folder;
        },
        onSpent: ({ costUsd }) => {
          recording.costUsd += costUsd;
        },
      });
    } catch (error) {
      recording.problem =
        error instanceof Error ? error.message : String(error);
    }
    return { plan, recording };
  } finally {
    log.close();
  }
}
