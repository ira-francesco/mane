import { type AppState, type ItemTest, recordingSchema } from "@mane/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import session from "../recorded/session.json";
import { RecordedBridge } from "./recorded-bridge";

const recording = recordingSchema.parse(session);
const { stepId, changes } = recording.restart;
const NEW_FILE = "src/app/invoices.service.ts";

let bridge: RecordedBridge;
beforeEach(() => {
  vi.useFakeTimers();
  bridge = new RecordedBridge(recording, 100);
});
afterEach(() => {
  bridge.close();
  vi.useRealTimers();
});

async function textOf(path: string): Promise<string | null> {
  const file = await bridge.readFile(path);
  return file.kind === "text" ? file.content : null;
}

it("starts from the mistake: the old service is copied", async () => {
  expect(await textOf(NEW_FILE)).toContain("return null");
  const result = await bridge.readStep(stepId);
  expect(result.kind).toBe("context");
  expect(JSON.stringify(result)).toContain("OrdersService");
});

it("holds only changes it can decide: new files of one block", () => {
  const views = [recording.first, recording.firstAgain, ...recording.growing];
  for (const { changes: list } of views) {
    expect(list.error).toBeNull();
    for (const change of list.changes) {
      expect(change).toMatchObject({ isNew: true, conflict: false });
      expect(change.blocks).toHaveLength(1);
    }
  }
});

it("grows the second branch step by step, only as it was recorded", async () => {
  const refused = { error: "agent-not-running" };
  expect(await bridge.restartFrom(stepId, [], false)).toEqual(refused);
  expect(await bridge.restartFrom("other", changes, false)).toEqual(refused);
  expect((await bridge.previewStep(stepId, [])).kind).toBe("error");

  const states: AppState[] = [];
  bridge.onState((state) => states.push(state));
  expect(await bridge.restartFrom(stepId, changes, false)).toEqual({
    error: null,
  });
  expect(await bridge.restartFrom(stepId, changes, false)).toEqual(refused);
  expect(states).toHaveLength(1);
  vi.runAllTimers();
  expect(states).toEqual(recording.growing.map(({ state }) => state));
  expect(await textOf(NEW_FILE)).not.toContain("return null");

  // Back and forth: each branch has its own files.
  const [first, second] = bridge.state.branches;
  const compared = await bridge.compareBranch(first?.id ?? "");
  expect(compared).toMatchObject({ files: [{ path: NEW_FILE }] });
  await bridge.switchBranch(first?.id ?? "", false);
  expect(await textOf(NEW_FILE)).toContain("return null");
  await bridge.switchBranch(second?.id ?? "", false);
  expect(await textOf(NEW_FILE)).not.toContain("return null");
});

it("decides the changes in memory, and asks before leaving them", async () => {
  const id = (await bridge.listChanges()).changes[0]?.blocks[0]?.id ?? "";
  expect(await bridge.acceptFile(NEW_FILE, ["other"])).toEqual({
    error: "block-changed",
  });
  expect(await bridge.acceptFile(NEW_FILE, [id])).toEqual({ error: null });
  expect((await bridge.listChanges()).changes).toEqual([]);
  expect((await bridge.listFiles()).files).toContain(NEW_FILE);
  expect(await bridge.restartFrom(stepId, changes, false)).toEqual({
    error: "accepted-later",
  });
  expect(await bridge.restartFrom(stepId, changes, true)).toEqual({
    error: null,
  });
});

it("takes away a new file that is rejected", async () => {
  const id = (await bridge.listChanges()).changes[0]?.blocks[0]?.id ?? "";
  await bridge.decideBlock(NEW_FILE, id, "reject");
  expect((await bridge.listFiles()).files).not.toContain(NEW_FILE);
  expect(await textOf(NEW_FILE)).toBeNull();
});

/** Invented counts: here only how they are played matters. */
function withTest() {
  const none = { mistake: 0, "no-mistake": 0, unusable: 0 };
  const pending: ItemTest = {
    id: "test",
    stepId,
    itemId: changes[0]?.itemId ?? "",
    rule: { text: "return null", mistakeIf: "present" },
    status: "pending",
    verdict: null,
    repeats: 5,
    counts: { with: none, without: none },
    costUsd: 0,
    message: "",
  };
  const done: ItemTest = {
    ...pending,
    status: "done",
    verdict: "probable-cause",
    counts: {
      with: { ...none, mistake: 5 },
      without: { ...none, "no-mistake": 5 },
    },
  };
  bridge = new RecordedBridge({ ...recording, testing: [pending, done] }, 100);
  const { itemId, rule } = pending;
  return { pending, done, start: () => bridge.startTest(stepId, itemId, rule) };
}

it("plays the recorded test once, and keeps its outcome", async () => {
  const { pending, done, start } = withTest();
  const refused = { error: "agent-not-running" };
  const { itemId } = pending;
  const other = { ...pending.rule, text: "other" };
  expect(await bridge.startTest(stepId, itemId, other)).toEqual(refused);
  expect(await bridge.startTest(stepId, "other", pending.rule)).toEqual(
    refused,
  );
  expect(bridge.state.tests).toEqual([]);

  expect(await start()).toEqual({ error: null });
  expect(bridge.state.tests).toEqual([pending]);
  // As in the app, one thing at a time.
  expect(await bridge.restartFrom(stepId, changes, false)).toEqual(refused);
  vi.runAllTimers();
  expect(bridge.state.tests).toEqual([done]);
  expect(await start()).toEqual(refused);

  await bridge.restartFrom(stepId, changes, false);
  vi.runAllTimers();
  expect(bridge.state.branches).toHaveLength(2);
  expect(bridge.state.tests).toEqual([done]);
});

it("can play the test again only if it was cancelled", async () => {
  const { pending, start } = withTest();
  await start();
  await bridge.cancelTest();
  vi.runAllTimers();
  expect(bridge.state.tests).toEqual([]);
  await start();
  expect(bridge.state.tests).toEqual([pending]);
});

it("has no test to play if none was recorded", async () => {
  const { itemId, rule } = withTest().pending;
  bridge = new RecordedBridge({ ...recording, testing: [] }, 100);
  expect(await bridge.startTest(stepId, itemId, rule)).toEqual({
    error: "agent-not-running",
  });
});

it("stops when it is closed", async () => {
  const listener = vi.fn();
  bridge.onState(listener);
  await bridge.restartFrom(stepId, changes, false);
  bridge.close();
  vi.runAllTimers();
  expect(listener).toHaveBeenCalledTimes(1);
});
