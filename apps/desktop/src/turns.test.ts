import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeModelClient, StepLog } from "@mane/core";
import type { StepSummary } from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openProject, workingCopyDir } from "./projects.js";
import { recoverSessions, runSessionTurn } from "./turns.js";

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
