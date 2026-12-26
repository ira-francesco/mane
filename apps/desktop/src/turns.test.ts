import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeModelClient, StepLog } from "@mane/core";
import type { StepSummary } from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openProject, workingCopyDir } from "./projects.js";
import { recoverSessions, runSessionTurn, stepContext } from "./turns.js";

const usage = { input_tokens: 100, output_tokens: 10 };
const answers = [
  {
    content: [
      { type: "text", text: "I will change it." },
      {
        type: "tool_use",
        id: "call-1",
        name: "edit_file",
        input: { path: "a.ts", old_text: "one", new_text: "two" },
      },
    ],
    stop_reason: "tool_use",
    usage,
  },
  {
    content: [{ type: "text", text: "Done." }],
    stop_reason: "end_turn",
    usage,
  },
];

let base: string;
let data: string;
let log: StepLog;
let sessionId: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "mane-turns-"));
  data = join(base, "data");
  const project = join(base, "project");
  await mkdir(project);
  await writeFile(join(project, "a.ts"), "one\n");
  log = StepLog.open(join(base, "steps.db"));
  sessionId = (await openProject(data, project, log)).id;
});

afterEach(async () => {
  log.close();
  await rm(base, { recursive: true, force: true });
});

const copy = () => readFile(join(workingCopyDir(data, sessionId), "a.ts"));

function turn(onStep: (step: StepSummary) => void) {
  return runSessionTurn({
    dataDir: data,
    log,
    sessionId,
    message: "Change it",
    model: new FakeModelClient(answers),
    signal: new AbortController().signal,
    onStep,
    logError: () => undefined,
  });
}

describe("runSessionTurn", { timeout: 30_000 }, () => {
  it("reports every step when it starts and when it ends", async () => {
    const steps: StepSummary[] = [];
    const result = await turn((step) => steps.push(step));

    expect(result).toEqual({ status: "done", message: "" });
    expect(steps.map((step) => step.status)).toEqual([
      "pending",
      "done",
      "pending",
      "done",
    ]);
    expect(steps[1]).toMatchObject({
      prompt: "Change it",
      entries: [
        { kind: "text", text: "I will change it." },
        { kind: "edit", source: "a.ts" },
      ],
    });
    expect(steps[3]?.prompt).toBeNull();
    expect((await copy()).toString()).toBe("two\n");
  });
});

describe("stepContext", { timeout: 30_000 }, () => {
  it("gives the saved request, with a place for each item", async () => {
    await turn(() => undefined);
    const [first, second] = log.listSteps(sessionId);
    const context = stepContext(log, sessionId, second?.id ?? "");
    expect(context.request).toEqual(second?.request);
    expect(context.inputTokens).toBe(100);
    expect(
      context.items.map((item) => [item.kind, item.path, item.enteredAtStep]),
    ).toEqual([
      ["instruction", ["system", 0], first?.id],
      ["user", ["messages", 0], first?.id],
      ["assistant", ["messages", 1], second?.id],
      ["edit", ["messages", 2, "content", 0], second?.id],
    ]);
  });

  it("has no tokens for a step that failed without an answer", async () => {
    await runSessionTurn({
      dataDir: data,
      log,
      sessionId,
      message: "Change it",
      model: { send: () => Promise.reject(new Error("overloaded")) },
      signal: new AbortController().signal,
      onStep: () => undefined,
      logError: () => undefined,
    });
    const step = log.listSteps(sessionId)[0];
    const context = stepContext(log, sessionId, step?.id ?? "");
    expect(context.items).toHaveLength(2);
    expect(context.inputTokens).toBeNull();
    expect(context.settingsTokens).toBeNull();
  });

  it("refuses the step of another session", async () => {
    await turn(() => undefined);
    const step = log.listSteps(sessionId)[0]?.id ?? "";
    const other = await openProject(data, join(base, "project"), log);
    expect(() => stepContext(log, other.id, step)).toThrow("Unknown step");
    expect(() => stepContext(log, sessionId, "nothing")).toThrow("Unknown");
  });
});

describe("recoverSessions", { timeout: 30_000 }, () => {
  it("restores the files of a step left open and marks it failed", async () => {
    // Stops half way, like a process that dies: the step stays pending.
    await new Promise<void>((stopped) => {
      void runSessionTurn({
        dataDir: data,
        log,
        sessionId,
        message: "Change it",
        model: { send: () => (stopped(), new Promise(() => undefined)) },
        signal: new AbortController().signal,
        onStep: () => undefined,
        logError: () => undefined,
      });
    });
    await writeFile(join(workingCopyDir(data, sessionId), "a.ts"), "half");

    const recovered: StepSummary[] = [];
    await recoverSessions(
      data,
      log,
      (_id, step) => recovered.push(step),
      () => undefined,
    );

    expect(recovered.map((step) => step.status)).toEqual(["failed"]);
    expect((await copy()).toString()).toBe("one\n");
    expect(log.pendingSessionIds()).toEqual([]);
  });
});
