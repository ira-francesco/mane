import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MODEL } from "../model/config.js";
import { FakeModelClient } from "../model/fake-model-client.js";
import type { ModelClient } from "../model/model-client.js";
import { reachedLimit, usageOf } from "../model/pricing.js";
import { SnapshotRepository } from "../snapshot-repo.js";
import { StepLog } from "../step-log.js";
import { makeTempDir, removeDir, writeFiles } from "../test-helpers.js";
import { recoverInterruptedSteps } from "../recovery.js";
import { describeContext } from "../context.js";
import {
  createAgentSession,
  restartTurn,
  runTurn,
  type RestartOptions,
  type TurnOptions,
} from "./run-turn.js";

let base: string;
let workTree: string;
let log: StepLog;
let snapshots: SnapshotRepository;
let sessionId: string;

beforeEach(async () => {
  base = await makeTempDir();
  workTree = join(base, "copy");
  await mkdir(workTree);
  await writeFiles(workTree, {
    "a.ts": "const a = 1;\n",
    "b.ts": "const b = 2;\n",
  });
  log = StepLog.open(join(base, "steps.db"));
  snapshots = await SnapshotRepository.open({
    dataDir: join(base, "data"),
    workTree,
  });
  sessionId = createAgentSession(log, base).id;
});

afterEach(async () => {
  log.close();
  await removeDir(base);
});

const usage = { input_tokens: 1000, output_tokens: 100 };
let callId = 0;
const call = (name: string, input: unknown) => ({
  type: "tool_use",
  id: `toolu_${String(++callId)}`,
  name,
  input,
});
const read = (path: string) => call("read_file", { path });
const search = (query: string) => call("search", { query });
const edit = (path: string, old_text: string, new_text: string) =>
  call("edit_file", { path, old_text, new_text });
const asks = (...content: unknown[]) => ({
  content,
  stop_reason: "tool_use",
  usage,
});
const says = (text: string) => ({
  content: [{ type: "text", text }],
  stop_reason: "end_turn",
  usage,
});

const turn = (model: ModelClient, overrides: Partial<TurnOptions> = {}) =>
  runTurn({
    sessionId,
    message: "Do it",
    log,
    snapshots,
    model,
    workTree,
    ...overrides,
  });
const contentOf = (path: string) => readFile(join(workTree, path), "utf8");
const steps = () => log.listSteps(sessionId);

const twoEdits = () => [
  asks(read("a.ts"), read("b.ts")),
  asks(edit("a.ts", "1", "10"), edit("b.ts", "2", "20")),
  says("Changed both."),
];

describe("runTurn", { timeout: 30_000 }, () => {
  it("reads two files and changes two", async () => {
    const model = new FakeModelClient(twoEdits());
    const seen: string[] = [];

    const result = await turn(model, {
      onStep: (step) => seen.push(step.status),
    });

    expect(result).toEqual({ status: "done", message: "" });
    expect(await contentOf("a.ts")).toBe("const a = 10;\n");
    expect(await contentOf("b.ts")).toBe("const b = 20;\n");
    expect(seen).toEqual([
      "pending",
      "done",
      "pending",
      "done",
      "pending",
      "done",
    ]);

    const [first, second, third] = steps();
    expect(second?.parentId).toBe(first?.id);
    expect(third?.parentId).toBe(second?.id);
    expect(first?.newItems.map((item) => item.kind)).toEqual([
      "assistant",
      "file",
      "file",
    ]);
    expect(second?.newItems.map((item) => item.kind)).toEqual([
      "assistant",
      "edit",
      "edit",
    ]);
    expect(log.listEdits(second?.id ?? "").map((e) => e.path)).toEqual([
      "a.ts",
      "b.ts",
    ]);
    expect(third?.items).toEqual([
      ...(second?.items ?? []),
      ...(second?.newItems ?? []).map((item) => ({
        ...item,
        enteredAtStep: third?.id,
      })),
    ]);
    // Invariant 1: saved and sent requests are the same.
    expect(steps().map((step) => step.request)).toEqual(model.requests);
    expect(log.totalCost({ sessionId })).toBeCloseTo(3 * 0.00015, 10);

    await snapshots.restore(second?.filesBefore ?? "");
    expect(await contentOf("a.ts")).toBe("const a = 1;\n");
    await snapshots.restore(second?.filesAfter ?? "");
    expect(await contentOf("a.ts")).toBe("const a = 10;\n");
  });

  it("sends the history of the earlier turns", async () => {
    await turn(new FakeModelClient([says("First answer")]));
    const model = new FakeModelClient([says("Second answer")]);

    await turn(model, { message: "And now?" });

    expect(model.requests[0]?.system).toHaveLength(1);
    expect(model.requests[0]?.messages).toEqual([
      { role: "user", content: "Do it" },
      { role: "assistant", content: says("First answer").content },
      { role: "user", content: "And now?" },
    ]);
  });

  it("gives tool errors back to the model and goes on", async () => {
    const model = new FakeModelClient([
      asks(read("missing.ts")),
      says("It is not there."),
    ]);

    await expect(turn(model)).resolves.toMatchObject({ status: "done" });

    expect(steps()[0]?.newItems[1]).toMatchObject({
      kind: "tool-error",
      source: "missing.ts",
    });
    expect(model.requests[1]?.messages.at(-1)?.content).toMatchObject([
      { is_error: true },
    ]);
  });

  it.each([
    ["max_tokens", "tool_use", "cut off"],
    ["refusal", "text", "declined"],
    ["model_context_window_exceeded", "text", "too long"],
    ["pause_turn", "text", "unexpectedly"],
    ["something_new", "text", "unexpectedly"],
    ["tool_use", "text", "unexpectedly"],
    ["end_turn", "tool_use", "unexpectedly"],
  ])(
    "fails the step on %s with %s, running no tool",
    async (reason, block, message) => {
      const content =
        block === "tool_use"
          ? [edit("a.ts", "1", "9")]
          : [{ type: "text", text: "..." }];
      const model = new FakeModelClient([
        { content, stop_reason: reason, usage },
      ]);

      const result = await turn(model);

      expect(result.status).toBe("failed");
      expect(result.message).toContain(message);
      expect(await contentOf("a.ts")).toBe("const a = 1;\n");
      expect(steps()).toMatchObject([
        { status: "failed", newItems: [], filesAfter: null },
      ]);
      // A failed answer was paid for too.
      expect(log.totalCost({ sessionId })).toBeGreaterThan(0);
    },
  );

  it("reports an error of the API and continues from the last good step", async () => {
    await turn(new FakeModelClient([says("Fine")]));
    const broken: ModelClient = {
      send: () => Promise.reject(new Error("overloaded")),
    };

    await expect(turn(broken, { message: "lost" })).resolves.toEqual({
      status: "failed",
      message: "overloaded",
    });
    const model = new FakeModelClient([says("Back")]);
    await turn(model, { message: "again" });

    expect(model.requests[0]?.messages.map((m) => m.content)).not.toContain(
      "lost",
    );
    expect(steps()[2]?.parentId).toBe(steps()[0]?.id);
  });

  it("cancels while waiting for the model", async () => {
    const controller = new AbortController();
    const slow: ModelClient = {
      send: (_, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
          controller.abort();
        }),
    };

    const result = await turn(slow, { signal: controller.signal });

    expect(result.status).toBe("cancelled");
    expect(steps()).toMatchObject([
      { status: "cancelled", response: null, usage: null },
    ]);
  });

  it("cancels between two tools and puts the files back", async () => {
    // Reports a cancellation as soon as the first edit is on disk.
    const changed = () =>
      readFileSync(join(workTree, "a.ts"), "utf8") !== "const a = 1;\n";
    let cancelled = false;
    const signal = {
      get aborted() {
        return cancelled;
      },
      throwIfAborted() {
        cancelled ||= changed();
        if (cancelled) throw new Error("aborted");
      },
    } as AbortSignal;
    const model = new FakeModelClient([
      asks(edit("a.ts", "1", "10"), edit("new.ts", "", "new")),
    ]);

    const result = await turn(model, { signal });

    expect(result.status).toBe("cancelled");
    expect(await contentOf("a.ts")).toBe("const a = 1;\n");
    await expect(contentOf("new.ts")).rejects.toThrow("ENOENT");
    expect(steps()).toMatchObject([{ status: "cancelled" }]);
    expect(log.listEdits(steps()[0]?.id ?? "")).toEqual([]);
  });

  it("does nothing if already cancelled", async () => {
    const model = new FakeModelClient([]);

    await expect(
      turn(model, { signal: AbortSignal.abort() }),
    ).resolves.toMatchObject({
      status: "cancelled",
    });
    expect(steps()).toEqual([]);
  });

  it("stops at the step limit, without losing the last results", async () => {
    const model = new FakeModelClient([asks(read("a.ts")), asks(read("b.ts"))]);

    await expect(turn(model, { maxSteps: 2 })).resolves.toMatchObject({
      status: "step-limit",
    });
    const next = new FakeModelClient([says("Going on")]);
    await turn(next, { message: "Go on" });

    expect(next.requests[0]?.messages.slice(-2)).toMatchObject([
      {
        role: "user",
        content: [{ type: "tool_result", content: "const b = 2;\n" }],
      },
      { role: "user", content: "Go on" },
    ]);
  });

  it.each([
    [{ sessionUsd: 0.0001, monthUsd: 10 }, "session"],
    [{ sessionUsd: 10, monthUsd: 0.0001 }, "monthly"],
  ])("stops at the spending limit %j", async (limits, word) => {
    const model = new FakeModelClient([asks(read("a.ts"))]);

    const result = await turn(model, { limits });

    expect(result.status).toBe("spending-limit");
    expect(result.message).toContain(word);
    expect(model.requests).toHaveLength(1);
  });

  it("counts only this month for the monthly limit", async () => {
    await turn(new FakeModelClient([says("x")]));
    const other = createAgentSession(log, base).id;
    const limits = { sessionUsd: 1, monthUsd: 0.0001 };
    const nextMonth = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000);

    expect(reachedLimit(log, other, limits)).toContain("monthly");
    expect(reachedLimit(log, other, limits, nextMonth)).toBeNull();
  });
});

describe("usageOf", () => {
  it("uses the higher price for the whole request over 100k tokens", () => {
    expect(
      usageOf(MODEL, { input_tokens: 100_000, output_tokens: 1000 }).costUsd,
    ).toBeCloseTo(0.0105, 10);
    expect(
      usageOf(MODEL, { input_tokens: 100_001, output_tokens: 1000 }).costUsd,
    ).toBeCloseTo(0.0525005, 10);
  });

  it("refuses a model without a price", () => {
    expect(() => usageOf("other-model", usage)).toThrow("No price");
  });
});

describe("restartTurn", { timeout: 30_000 }, () => {
  /** Awkward bytes: CRLF, no final newline, a NUL. */
  const bytes = Buffer.from("x\r\ny\n\0z");
  const restart = (
    model: ModelClient,
    stepId: string,
    overrides: Partial<RestartOptions> = {},
  ) =>
    restartTurn({
      sessionId,
      stepId,
      changes: [],
      log,
      snapshots,
      model,
      workTree,
      ...overrides,
    });
  /** Every file of the working copy, byte for byte. */
  const files = async () => {
    const names = (await readdir(workTree)).sort();
    const contents = await Promise.all(
      names.map((name) => readFile(join(workTree, name), "base64")),
    );
    return Object.fromEntries(names.map((name, i) => [name, contents[i]]));
  };
  const itemOf = (kind: string, stepIndex: number) =>
    steps()[stepIndex]?.items.find((item) => item.kind === kind)?.id ?? "";

  /** One turn: reads, changes and creates files, says it is done. */
  async function original() {
    await writeFiles(workTree, { "odd.bin": bytes });
    const before = await files();
    await turn(
      new FakeModelClient([
        asks(read("a.ts"), read("b.ts")),
        asks(edit("a.ts", "1", "10"), edit("new.ts", "", "new")),
        says("Changed."),
      ]),
    );
    // The user changes something too, after the turn.
    await writeFiles(workTree, { "odd.bin": "changed" });
    return { before, after: await files(), saved: steps() };
  }

  it("starts a sibling from the same files and leaves the branch as it was", async () => {
    const { before, saved } = await original();
    const second = saved[1];
    const file = itemOf("file", 1);
    let seen: unknown;
    const answers = new FakeModelClient([
      asks(edit("b.ts", "2", "22")),
      says("Another way."),
    ]);
    const model: ModelClient = {
      send: async (request, signal) => {
        seen ??= await files();
        return answers.send(request, signal);
      },
    };

    const result = await restart(model, second?.id ?? "", {
      changes: [{ itemId: file, state: "off" }],
    });

    expect(result.status).toBe("done");
    // Invariant 3: what the model starts from is what the step started from.
    expect(seen).toEqual(before);
    // Invariant 2: nothing of the old branch changed.
    expect(steps().slice(0, 3)).toEqual(saved);
    const [, , , sibling, last] = steps();
    expect(sibling?.parentId).toBe(second?.parentId);
    expect(sibling?.filesBefore).toBe(second?.filesBefore);
    expect(last?.parentId).toBe(sibling?.id);
    expect(log.headStep(sessionId)?.id).toBe(last?.id);
    // Invariant 1, with the change in it.
    expect(sibling?.request).toEqual(answers.requests[0]);
    expect(JSON.stringify(sibling?.request)).toContain("[content removed]");
    expect(JSON.stringify(sibling?.request)).not.toContain("const a");
    const changed = sibling?.items.find(({ id }) => id === file);
    expect(changed).toMatchObject({
      state: "off",
      content: "const a = 1;\n",
      enteredAtStep: sibling?.id,
    });
    expect(await contentOf("a.ts")).toBe("const a = 1;\n");
    expect(await contentOf("b.ts")).toBe("const b = 22;\n");

    // The next message goes on from the new branch.
    const next = new FakeModelClient([says("Yes.")]);
    await turn(next, { message: "Sure?" });
    const sent = JSON.stringify(next.requests[0]);
    expect(sent).toContain("Another way.");
    expect(sent).not.toContain("Changed.");
  });

  it("starts from the first step, and gives back a text switched off", async () => {
    const { saved } = await original();
    const instruction = itemOf("instruction", 0);
    await restart(new FakeModelClient([says("One")]), saved[0]?.id ?? "", {
      changes: [{ itemId: instruction, state: "off" }],
    });
    const fork = log.headStep(sessionId);
    expect(fork?.parentId).toBeNull();
    expect(fork?.request).not.toHaveProperty("system");

    const model = new FakeModelClient([says("Two")]);
    await restart(model, fork?.id ?? "", {
      changes: [{ itemId: instruction, state: "on" }],
    });
    expect(model.requests[0]).toEqual(saved[0]?.request);
  });

  it("goes back to the old branch if the first step fails or is cancelled", async () => {
    const { after, saved } = await original();
    const id = saved[1]?.id ?? "";
    const failing: ModelClient = {
      send: () => Promise.reject(new Error("overloaded")),
    };
    expect((await restart(failing, id)).status).toBe("failed");
    expect(await files()).toEqual(after);

    const controller = new AbortController();
    const cancelled: ModelClient = {
      send: () => {
        controller.abort();
        return Promise.reject(new Error("aborted"));
      },
    };
    const options = { signal: controller.signal };
    expect((await restart(cancelled, id, options)).status).toBe("cancelled");
    expect(await files()).toEqual(after);
    expect(log.headStep(sessionId)?.id).toBe(saved[2]?.id);
  });

  it("goes back to the old branch after a sudden stop", async () => {
    const { after, before, saved } = await original();
    // The files are already the old ones, and the step is still open.
    await new Promise<void>((stopped) => {
      const hanging: ModelClient = {
        send: () => {
          stopped();
          return new Promise(() => undefined);
        },
      };
      void restart(hanging, saved[1]?.id ?? "");
    });
    expect(await files()).toEqual(before);

    await recoverInterruptedSteps(log, sessionId, snapshots);

    expect(await files()).toEqual(after);
    expect(log.headStep(sessionId)?.id).toBe(saved[2]?.id);
  });

  it("keeps the new branch if a later step fails", async () => {
    const { saved } = await original();
    const model = new FakeModelClient([asks(edit("b.ts", "2", "22"))]);
    const result = await restart(model, saved[1]?.id ?? "");
    expect(result.status).toBe("failed");
    expect(log.headStep(sessionId)?.id).toBe(steps()[3]?.id);
    expect(await contentOf("a.ts")).toBe("const a = 1;\n");
    expect(await contentOf("b.ts")).toBe("const b = 22;\n");
  });

  it("does not give a file switched off back, also in later turns", async () => {
    await turn(
      new FakeModelClient([
        asks(read("./a.ts"), search("const")),
        asks(read("a.ts")),
        says("Done."),
      ]),
    );
    const last = steps()[2];
    if (!last) throw new Error("Three steps expected");
    const reads = last.items.filter(({ kind }) => kind === "file");
    expect(reads.map(({ source }) => source)).toEqual(["a.ts", "a.ts"]);
    const found = last.items.find(({ kind }) => kind === "search");
    const [file] = describeContext(last).items.filter(
      ({ itemId }) => itemId === reads[0]?.id,
    );
    expect(file?.traces).toEqual({ model: true, searches: [found?.id] });

    // One change switches off every read of the file.
    const model = new FakeModelClient([
      asks(read("a.ts"), search("const")),
      says("Without it."),
    ]);
    await restart(model, last.id, {
      changes: [
        { itemId: reads[0]?.id ?? "", state: "off" },
        { itemId: found?.id ?? "", state: "off" },
      ],
    });
    const next = new FakeModelClient([
      asks(read("a.ts"), search("a =")),
      says("No."),
    ]);
    await turn(next, { message: "Read it again" });

    const sent = JSON.stringify([...model.requests, ...next.requests]);
    expect(sent).not.toContain("const a");
    expect(sent).toContain("This file is not available");
    expect(sent).toContain("This search is not available");
  });

  it("refuses the step of another session", async () => {
    const { saved, after } = await original();
    const other = createAgentSession(log, base).id;
    const model = new FakeModelClient([]);
    await expect(
      restart(model, saved[1]?.id ?? "", { sessionId: other }),
    ).rejects.toThrow("Unknown step");
    expect(await files()).toEqual(after);
  });
});
