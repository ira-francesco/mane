import {
  buildRequest,
  FakeModelClient,
  MODEL,
  RuleNotMetError,
  StepLog,
  type ModelClient,
} from "@mane/core";
import type { ContextItem, ItemTest, MistakeRule } from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startSessionTest, type SessionTestOptions } from "./tests.js";

const answer = (new_text: string) => ({
  content: [
    {
      type: "tool_use",
      id: "e",
      name: "edit_file",
      input: { path: "a.ts", old_text: "", new_text },
    },
  ],
  stop_reason: "tool_use",
  usage: { input_tokens: 100, output_tokens: 10 },
});
const WRONG = answer("return null;");
const RIGHT = answer("throw error;");
const rule: MistakeRule = { text: "return null;", mistakeIf: "present" };
const item = (id: string, kind: ContextItem["kind"]): ContextItem => ({
  id,
  kind,
  source: id,
  enteredAtStep: null,
  content: id,
  state: "on",
});

let log: StepLog;
let sessionId: string;
let stepId: string;
let removed: number;

beforeEach(() => {
  removed = 0;
  log = StepLog.open(":memory:");
  sessionId = log.createSession({ folder: "/x", model: MODEL, params: {} }).id;
  const items = [item("rules", "instruction"), item("message", "user")];
  stepId = log.createStep({
    sessionId,
    parentId: null,
    items,
    request: buildRequest(items, { model: MODEL, max_tokens: 10, tools: [] }),
    filesBefore: "a",
  }).id;
  log.completeStep(stepId, {
    status: "done",
    response: WRONG,
    usage: { inputTokens: 100, outputTokens: 10, costUsd: 0.000015 },
    newItems: [],
    filesAfter: "a",
    edits: [],
  });
});
afterEach(() => {
  log.close();
});

function start(model: ModelClient, more: Partial<SessionTestOptions> = {}) {
  const seen: ItemTest[] = [];
  const started = startSessionTest({
    log,
    sessionId,
    stepId,
    itemId: "rules",
    rule,
    model,
    signal: new AbortController().signal,
    files: {
      filesAt: () => Promise.reject(new Error("The disk is full.")),
      remove: () => {
        removed++;
        return Promise.resolve();
      },
    },
    logError: () => undefined,
    onChange: (test) => seen.push(test),
    ...more,
  });
  return { seen, started };
}
const times = <T>(count: number, value: T) =>
  Array.from({ length: count }, () => value);

describe("startSessionTest", () => {
  it("counts the answers one by one, up to the verdict", async () => {
    const model = new FakeModelClient([...times(5, WRONG), ...times(5, RIGHT)]);
    const { seen, started } = start(model);
    const { test, ended } = await started;
    expect(test).toMatchObject({ status: "pending", costUsd: 0, repeats: 5 });
    await ended;
    // The cost, then the count.
    expect(seen).toHaveLength(21);
    expect(seen[0]?.costUsd).toBeCloseTo(0.000015, 10);
    expect(seen[1]?.counts.with.mistake).toBe(1);
    expect(removed).toBe(1);
    expect(seen.at(-1)).toMatchObject({
      id: test.id,
      status: "done",
      verdict: "probable-cause",
      counts: { with: { mistake: 5 }, without: { "no-mistake": 5 } },
      message: "",
    });
    expect(seen.at(-1)?.costUsd).toBeCloseTo(0.00015, 10);
  });

  it("says why it failed", async () => {
    const { seen, started } = start(new FakeModelClient([WRONG]));
    await (
      await started
    ).ended;
    expect(seen.at(-1)).toMatchObject({
      status: "failed",
      verdict: null,
      message: "The fake model has no answer left",
    });
  });

  it("counts what it costs to read, and removes the files", async () => {
    const reads = {
      ...WRONG,
      content: [
        {
          type: "tool_use",
          id: "r",
          name: "read_file",
          input: { path: "a.ts" },
        },
      ],
    };
    const { seen, started } = start(new FakeModelClient(times(3, reads)));
    await (
      await started
    ).ended;
    expect(seen.at(-1)).toMatchObject({
      status: "failed",
      message: "The disk is full.",
      counts: { with: { mistake: 0, "no-mistake": 0, unusable: 0 } },
    });
    expect(seen.at(-1)?.costUsd).toBeCloseTo(0.000045, 10);
    expect(removed).toBe(1);
  });

  it("can be cancelled", async () => {
    const stop = new AbortController();
    const { seen, started } = start(new FakeModelClient(times(10, WRONG)), {
      signal: stop.signal,
    });
    const { ended } = await started;
    stop.abort();
    await ended;
    expect(seen.at(-1)).toMatchObject({ status: "cancelled", message: "" });
  });

  it("sends nothing if the saved answer has no such mistake", async () => {
    const model = new FakeModelClient([]);
    const { seen, started } = start(model, { rule: { ...rule, text: "x" } });
    await expect(started).rejects.toThrow(RuleNotMetError);
    expect(model.requests).toEqual([]);
    expect(seen).toEqual([]);
  });
});
