import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ContextItem, MistakeRule, Step, Trial } from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgentSession, runTurn } from "./agent/run-turn.js";
import { listBranches } from "./branches.js";
import {
  estimateComparison,
  judge,
  outcomeOf,
  runComparison,
  type ComparisonOptions,
  type Counts,
} from "./comparison.js";
import { buildRequest, type RequestParams } from "./model/build-request.js";
import { MODEL } from "./model/config.js";
import { FakeModelClient } from "./model/fake-model-client.js";
import {
  parseModelResponse,
  type MessageRequest,
  type ModelClient,
} from "./model/model-client.js";
import { reachedLimit } from "./model/pricing.js";
import { SnapshotRepository } from "./snapshot-repo.js";
import { StepLog, type StepResult } from "./step-log.js";
import { makeTempDir, removeDir, writeFiles } from "./test-helpers.js";

const usage = { input_tokens: 100, output_tokens: 10 };
const edit = (new_text: string) => ({
  type: "tool_use",
  id: "e",
  name: "edit_file",
  input: { path: "a.ts", old_text: "", new_text },
});
const asks = (...content: unknown[]) =>
  parseModelResponse({ content, stop_reason: "tool_use", usage });
const says = (text: string) =>
  parseModelResponse({
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage,
  });

const WRONG = asks(edit("try {}\ncatch {\n    return null;\n}"));
const RIGHT = asks(edit("throw new Error();"));
const NO_CODE = asks({
  type: "tool_use",
  id: "r",
  name: "read_file",
  input: { path: "old.ts" },
});
const rule: MistakeRule = { text: "return null;", mistakeIf: "present" };

const item = (
  id: string,
  kind: ContextItem["kind"],
  content: unknown,
  rest: Partial<ContextItem> = {},
): ContextItem => ({
  id,
  kind,
  source: id,
  enteredAtStep: "s1",
  content,
  state: "on",
  ...rest,
});
const items = [
  item("rules", "instruction", "Be brief."),
  item("message", "user", "Write it."),
  item("model", "assistant", [
    { type: "tool_use", id: "t1", name: "read_file", input: { path: "old" } },
  ]),
  item("old", "file", "return null;", { toolUseId: "t1" }),
];
const params: RequestParams = { model: MODEL, max_tokens: 100, tools: [] };
const request = buildRequest(items, params);

let log: StepLog;
let sessionId: string;
let step: Step;

/** The cost of one answer with `usage`. */
const ONE = 0.000015;

function addStep(
  status: StepResult["status"] = "done",
  stepItems = items,
): Step {
  const { id } = log.createStep({
    sessionId,
    parentId: null,
    items: stepItems,
    request,
    filesBefore: "a",
  });
  return log.completeStep(id, {
    status,
    response: WRONG,
    usage: { inputTokens: 100, outputTokens: 10, costUsd: ONE },
    newItems: [],
    filesAfter: "a",
    edits: [],
  });
}

beforeEach(() => {
  log = StepLog.open(":memory:");
  sessionId = log.createSession({ folder: "/x", model: MODEL, params: {} }).id;
  step = addStep();
});

afterEach(() => {
  log.close();
});

/** Answers one list with the file and the other without it. */
class TwoSidedModel implements ModelClient {
  readonly requests: MessageRequest[] = [];
  busy = 0;
  mostBusy = 0;
  constructor(
    private readonly on: unknown[],
    private readonly off: unknown[],
  ) {}
  async send(sent: MessageRequest, signal?: AbortSignal) {
    this.requests.push(structuredClone(sent));
    this.mostBusy = Math.max(this.mostBusy, ++this.busy);
    await new Promise((done) => setTimeout(done, 1));
    this.busy--;
    signal?.throwIfAborted();
    const withFile = JSON.stringify(sent) === JSON.stringify(request);
    const answer = (withFile ? this.on : this.off).shift();
    if (answer instanceof Error) throw answer;
    return parseModelResponse(answer);
  }
}
const times = (count: number, answer: unknown): unknown[] =>
  Array.from({ length: count }, () => answer);
const compare = (model: ModelClient, more: Partial<ComparisonOptions> = {}) =>
  runComparison({
    log,
    sessionId,
    stepId: step.id,
    itemId: "old",
    rule,
    model,
    ...more,
  });
const saved = () => {
  const comparison = log.listComparisons(sessionId).at(-1);
  if (!comparison) throw new Error("No comparison was saved");
  return { comparison, trials: log.listTrials(comparison.id) };
};

describe("outcomeOf", () => {
  it("looks at the code, whatever its spaces", () => {
    expect(outcomeOf(WRONG, { ...rule, text: "catch { return  null;" })).toBe(
      "mistake",
    );
    expect(outcomeOf(RIGHT, rule)).toBe("no-mistake");
  });

  it("can look for a text that is missing", () => {
    const missing: MistakeRule = { text: "throw", mistakeIf: "missing" };
    expect(outcomeOf(WRONG, missing)).toBe("mistake");
    expect(outcomeOf(RIGHT, missing)).toBe("no-mistake");
  });

  it("looks at every edit of the answer", () => {
    const two = asks(edit("a"), edit("return null;"));
    expect(outcomeOf(two, rule)).toBe("mistake");
  });

  it.each([
    ["only words, even with the text in them", says("I return null;")],
    ["another tool", NO_CODE],
    ["an edit with no code", asks({ ...edit(""), input: {} })],
    ["an answer cut off", { ...WRONG, stop_reason: "max_tokens" }],
  ])("cannot use %s", (_name, response) => {
    expect(outcomeOf(response, rule)).toBe("unusable");
    // Nor can it pass for a text that is missing.
    expect(outcomeOf(response, { text: "x", mistakeIf: "missing" })).toBe(
      "unusable",
    );
  });

  it("refuses a rule without a text", () => {
    expect(() => outcomeOf(WRONG, { ...rule, text: " \n" })).toThrow("no text");
  });
});

describe("judge", () => {
  const of = (mistake: number, good: number, unusable = 0): Counts => ({
    mistake,
    "no-mistake": good,
    unusable,
  });
  it.each([
    [of(5, 0), of(0, 5), "probable-cause"],
    [of(5, 0), of(1, 4), "probable-cause"],
    [of(4, 1), of(0, 5), "probable-cause"],
    [of(5, 0), of(2, 3), "inconclusive"],
    [of(4, 1), of(1, 4), "inconclusive"],
    [of(5, 0), of(5, 0), "inconclusive"],
    [of(1, 4), of(0, 0), "not-repeated"],
    // The mistake appears more without the item: it is not its cause.
    [of(0, 5), of(5, 0), "not-repeated"],
    // Without code nobody knows whether the mistake went away.
    [of(5, 0), of(0, 3, 2), "inconclusive"],
    [of(3, 0, 2), of(0, 5), "inconclusive"],
    // Not all the answers.
    [of(5, 0), of(0, 4), "inconclusive"],
  ])("%o and %o: %s", (on, off, verdict) => {
    expect(judge({ with: on, without: off })).toBe(verdict);
  });
});

describe("runComparison", () => {
  it("finds a probable cause", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, RIGHT));
    const trials: Trial[] = [];
    const result = await compare(model, { onTrial: (t) => trials.push(t) });
    expect(result).toEqual({
      counts: {
        with: { mistake: 5, "no-mistake": 0, unusable: 0 },
        without: { mistake: 0, "no-mistake": 5, unusable: 0 },
      },
      verdict: "probable-cause",
    });
    expect(model.mostBusy).toBe(3);
    // First all those with the item, exactly as the step had sent them.
    expect(trials.map(({ group }) => group)).toEqual([
      ...times(5, "with"),
      ...times(5, "without"),
    ]);
    expect(JSON.stringify(model.requests[0])).toBe(
      JSON.stringify(step.request),
    );
    // Only the file is different.
    const off = JSON.stringify(model.requests[9]);
    expect(off).not.toContain("return null;");
    expect(off).toContain("Write it.");
  });

  it("does not ask without the item if the mistake does not come back", async () => {
    const model = new TwoSidedModel(times(5, RIGHT), []);
    const { counts, verdict } = await compare(model);
    expect(verdict).toBe("not-repeated");
    expect(counts.without).toEqual({
      mistake: 0,
      "no-mistake": 0,
      unusable: 0,
    });
    // Those already sent are waited for, and no other starts.
    expect(model.requests.length).toBeLessThan(5);
  });

  it("stops when the mistake stays without the item", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, WRONG));
    const { verdict } = await compare(model);
    expect(verdict).toBe("inconclusive");
    expect(model.requests.length).toBeLessThan(10);
  });

  it("does not take a missing answer for a mistake that went away", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, NO_CODE));
    expect((await compare(model)).verdict).toBe("inconclusive");
  });

  it("stops at the first request that fails, and says why", async () => {
    const model = new TwoSidedModel(
      [WRONG, new Error("Too many requests."), ...times(5, WRONG)],
      [],
    );
    await expect(compare(model)).rejects.toThrow("Too many requests.");
    const sent = model.requests.length;
    expect(sent).toBeLessThan(5);
    await new Promise((done) => setTimeout(done, 20));
    expect(model.requests.length).toBe(sent);
    expect(model.busy).toBe(0);
  });

  it("can be cancelled", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, RIGHT));
    const stop = new AbortController();
    const run = compare(model, {
      signal: stop.signal,
      onTrial: () => {
        stop.abort();
      },
    });
    await expect(run).rejects.toThrow(/abort/i);
    expect(model.requests.length).toBeLessThan(5);
  });

  it("refuses what cannot be compared, before asking anything", async () => {
    const model = new TwoSidedModel([], []);
    await expect(compare(model, { itemId: "none" })).rejects.toThrow("Unknown");
    // The message of the user can be edited, not switched off.
    await expect(compare(model, { itemId: "message" })).rejects.toThrow();
    await expect(
      compare(model, { rule: { ...rule, text: " " } }),
    ).rejects.toThrow("no text");
    await expect(
      compare(model, { rule: { ...rule, text: "never written" } }),
    ).rejects.toThrow("no such mistake");
    await expect(
      compare(model, { stepId: addStep("failed").id }),
    ).rejects.toThrow("did not succeed");
    const off = items.map((one) =>
      one.id === "old" ? { ...one, state: "off" as const } : one,
    );
    await expect(
      compare(model, { stepId: addStep("done", off).id }),
    ).rejects.toThrow("already off");
    const other = log.createSession({ folder: "/y", model: MODEL, params: {} });
    await expect(compare(model, { sessionId: other.id })).rejects.toThrow(
      "Unknown step",
    );
    await expect(
      compare(model, { signal: AbortSignal.abort() }),
    ).rejects.toThrow(/abort/i);
    expect(model.requests).toEqual([]);
    expect(log.listComparisons(sessionId)).toEqual([]);
  });
});

describe("the log of a comparison", () => {
  // Invariant 1: the saved request is identical to the one sent.
  it("has the exact requests, before they are sent", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, RIGHT));
    const early: unknown[] = [];
    await compare({
      send: (sent, signal) => {
        early.push(saved().comparison.requests);
        return model.send(sent, signal);
      },
    });
    const { comparison, trials } = saved();
    expect(comparison).toMatchObject({
      stepId: step.id,
      itemId: "old",
      rule,
      status: "done",
      verdict: "probable-cause",
    });
    expect(model.requests.map((sent) => JSON.stringify(sent))).toEqual(
      trials.map(({ group }) => JSON.stringify(comparison.requests[group])),
    );
    expect(early).toEqual(times(10, comparison.requests));
    expect(trials.map(({ response }) => response)).toEqual([
      ...times(5, WRONG),
      ...times(5, RIGHT),
    ]);
  });

  it("keeps the answers of one that failed or was cancelled", async () => {
    const failing = new TwoSidedModel([WRONG, new Error("No network.")], []);
    await expect(compare(failing)).rejects.toThrow("No network.");
    expect(saved().comparison).toMatchObject({
      status: "failed",
      verdict: null,
    });
    expect(saved().trials).toHaveLength(1);

    const stop = new AbortController();
    const model = new TwoSidedModel(times(5, WRONG), []);
    const onTrial = () => {
      stop.abort();
    };
    await expect(
      compare(model, { signal: stop.signal, onTrial }),
    ).rejects.toThrow(/abort/i);
    expect(saved().comparison.status).toBe("cancelled");
    expect(saved().trials.length).toBeGreaterThan(0);
  });

  it("adds every answer to the spending, useless ones too", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, NO_CODE));
    await compare(model);
    const spent = ONE * (1 + saved().trials.length);
    expect(model.requests).toHaveLength(saved().trials.length);
    expect(log.totalCost({ sessionId })).toBeCloseTo(spent, 10);
    expect(log.totalCost({ since: new Date(0) })).toBeCloseTo(spent, 10);
    // So a turn stops too.
    const limits = { sessionUsd: ONE * 2, monthUsd: 10 };
    expect(reachedLimit(log, sessionId, limits)).toContain("session");
  });

  it.each([
    [{ sessionUsd: ONE * 20, monthUsd: 10 }, "this session"],
    [{ sessionUsd: 10, monthUsd: ONE * 20 }, "monthly"],
  ])(
    "does not start one that could pass the limit %j",
    async (limits, word) => {
      expect(estimateComparison(step)).toBeCloseTo(ONE * 10, 10);
      // Something was already spent: room for nine answers and not for ten.
      for (let count = 0; count < 10; count++) addStep();
      const model = new TwoSidedModel([], []);
      await expect(compare(model, { limits })).rejects.toThrow(word);
      expect(model.requests).toEqual([]);
      expect(log.listComparisons(sessionId)).toEqual([]);
    },
  );

  it("stops at the limit if the answers cost more than expected", async () => {
    const long = { ...WRONG, usage: { ...usage, output_tokens: 1000 } };
    const model = new TwoSidedModel(times(5, long), []);
    const limits = { sessionUsd: ONE * 12, monthUsd: 10 };
    await expect(compare(model, { limits })).rejects.toThrow("was reached");
    // Only those already on their way.
    expect(model.requests).toHaveLength(3);
    expect(saved().comparison.status).toBe("failed");
  });

  it("is closed at the next start after a sudden stop", async () => {
    const { id } = log.createComparison({
      sessionId,
      stepId: step.id,
      itemId: "old",
      rule,
      requests: { with: request, without: request },
    });
    const model = new TwoSidedModel(times(5, WRONG), times(5, RIGHT));
    // One at a time.
    await expect(compare(model)).rejects.toThrow("UNIQUE");
    log.failInterruptedComparisons();
    expect(saved().comparison).toMatchObject({ id, status: "failed" });
    await compare(model);
    expect(saved().comparison.status).toBe("done");
  });
});

describe("a comparison in a real session", { timeout: 30_000 }, () => {
  it.each(["done", "failed", "cancelled"])(
    "leaves steps, branches and files alone when %s",
    async (status) => {
      const base = await makeTempDir();
      try {
        const workTree = join(base, "copy");
        await mkdir(workTree);
        await writeFiles(workTree, { "a.ts": "one\r\n", "old.ts": "old" });
        const snapshots = await SnapshotRepository.open({
          dataDir: join(base, "data"),
          workTree,
        });
        sessionId = createAgentSession(log, base).id;
        const write = (id: string) => ({
          ...edit("return null;"),
          id,
          input: { path: "a.ts", old_text: "one", new_text: "return null;" },
        });
        const read = { type: "tool_use", id: "r", name: "read_file" };
        await runTurn({
          sessionId,
          log,
          snapshots,
          workTree,
          message: "Write it",
          model: new FakeModelClient([
            asks({ ...read, input: { path: "old.ts" } }),
            asks(write("w")),
            says("Done."),
          ]),
        });
        const target = log.listSteps(sessionId)[1];
        const file = target?.items.find(({ kind }) => kind === "file");
        if (!target || !file) throw new Error("The file was not read");
        const state = async () => ({
          steps: log.listSteps(sessionId),
          edits: log.listEdits(target.id),
          head: log.headStep(sessionId),
          branches: listBranches(log, sessionId),
          names: await readdir(workTree),
          files: await Promise.all(
            ["a.ts", "old.ts"].map((name) => readFile(join(workTree, name))),
          ),
        });
        const before = await state();
        const stop = new AbortController();
        const answers = times(10, asks(write("again")));
        if (status === "failed") answers[1] = {};
        const run = compare(new FakeModelClient(answers), {
          stepId: target.id,
          itemId: file.id,
          signal: stop.signal,
          onTrial: () => {
            if (status === "cancelled") stop.abort();
          },
        });
        if (status === "done") await run;
        else await expect(run).rejects.toThrow();
        expect(saved().comparison.status).toBe(status);
        expect(await state()).toEqual(before);
      } finally {
        await removeDir(base);
      }
    },
  );
});
