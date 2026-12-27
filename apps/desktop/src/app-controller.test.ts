import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  toAgentMessageSchema,
  type AppState,
  type ItemTest,
} from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentChild } from "./agent-supervisor.js";
import { ApiKeyStore, type KeyCrypto } from "./api-key.js";
import { AppController } from "./app-controller.js";

const KEY = "sk-test-FAKE-0123456789";

/** Reversible and unreadable, unlike the real one it needs no system. */
const scramble = (data: Buffer) => Buffer.from(data.map((byte) => byte ^ 0x5a));
const crypto: KeyCrypto = {
  isAsyncEncryptionAvailable: () => Promise.resolve(true),
  encryptStringAsync: (text) => Promise.resolve(scramble(Buffer.from(text))),
  decryptStringAsync: (data) =>
    Promise.resolve({
      result: scramble(data).toString(),
      shouldReEncrypt: false,
    }),
};

class FakeChild extends EventEmitter implements AgentChild {
  readonly sent: unknown[] = [];
  /** What the API says of a key. */
  keyCheck = "valid";
  postMessage(message: unknown): void {
    const data = toAgentMessageSchema.parse(message);
    if (data.type !== "check-api-key") {
      this.sent.push(message);
      return;
    }
    setImmediate(() => {
      this.emit("message", {
        type: "api-key-checked",
        requestId: data.requestId,
        result: this.keyCheck,
      });
    });
  }
  kill(): void {
    this.sent.length = 0;
  }
}

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mane-key-"));
  file = join(dir, "api-key.bin");
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

function setup(
  overrides: Partial<{
    crypto: KeyCrypto;
    isPlainText: boolean;
    folder: string;
  }> = {},
) {
  const published: AppState[] = [];
  const logs: string[] = [];
  const children: FakeChild[] = [];
  const logError = (message: string) => logs.push(message);
  const keys = new ApiKeyStore({
    file,
    crypto: overrides.crypto ?? crypto,
    isPlainText: () => overrides.isPlainText ?? false,
    logError,
  });
  const controller = new AppController({
    keys,
    spawnAgent: () => {
      const child = new FakeChild();
      children.push(child);
      return child;
    },
    chooseFolder: () => Promise.resolve(overrides.folder ?? null),
    publish: (state) => published.push(state),
    logError,
  });
  const ready = (git = true) => {
    children.at(-1)?.emit("message", { type: "ready", git });
  };
  /** Everything that reaches the window or the logs. */
  const visible = () => JSON.stringify([published, logs, controller.state]);
  return { controller, keys, children, ready, visible };
}

const keyMessage = { type: "set-api-key", apiKey: KEY };

describe("the API key", () => {
  it("is saved encrypted, and never reaches the window or the logs", async () => {
    const { controller, children, ready, visible } = setup();
    await controller.start();
    ready();

    expect(await controller.setApiKey(KEY)).toEqual({ error: null });

    expect(controller.state.apiKey).toBe("saved");
    expect((await readFile(file)).includes(KEY)).toBe(false);
    expect(children[0]?.sent).toEqual([keyMessage]);
    expect(visible()).not.toContain(KEY);
  });

  it("is read at the next start and given to every new agent", async () => {
    await setup().controller.setApiKey(KEY);
    const { controller, children, ready } = setup();
    await controller.start();
    ready();
    children[0]?.emit("exit", 1);
    controller.restartAgent();
    ready();

    expect(controller.state.apiKey).toBe("saved");
    expect(children.map((child) => child.sent)).toEqual([
      [keyMessage],
      [keyMessage],
    ]);
  });

  it("stays in memory only where it cannot be protected", async () => {
    await writeFile(file, "an older key");
    const { controller, ready } = setup({ isPlainText: true });
    await controller.start();
    ready();
    expect(await controller.setApiKey(KEY)).toEqual({ error: null });
    expect(controller.state.apiKey).toBe("memory");
    await expect(readFile(file)).rejects.toThrow();
  });

  it("does not show up in the error when saving fails", async () => {
    const { controller, visible } = setup({
      crypto: {
        ...crypto,
        encryptStringAsync: (text) =>
          Promise.reject(new Error(`cannot encrypt ${text}`)),
      },
    });
    expect(await controller.setApiKey(KEY)).toEqual({ error: "key-not-saved" });
    expect(controller.state.apiKey).toBe("memory");
    expect(visible()).not.toContain(KEY);
  });

  it("is not kept if the API rejects it, and the old one stays", async () => {
    const { controller, keys, children, ready, visible } = setup();
    await controller.start();
    ready();
    await controller.setApiKey(KEY);
    const child = children[0];
    if (child) child.keyCheck = "rejected";
    expect(await controller.setApiKey("sk-test-WRONG-0123")).toEqual({
      error: "key-rejected",
    });
    expect(keys.key).toBe(KEY);
    expect(child?.sent).toEqual([keyMessage]);
    expect(visible()).not.toContain("WRONG");
  });

  it("is kept if it cannot be checked, and the user is told", async () => {
    const { controller, children, ready } = setup();
    await controller.start();
    ready();
    const child = children[0];
    if (child) child.keyCheck = "unknown";
    expect(await controller.setApiKey(KEY)).toEqual({
      error: "key-not-checked",
    });
    expect(controller.state.apiKey).toBe("saved");
  });

  it("is asked again if the saved one cannot be decrypted", async () => {
    await writeFile(file, "damaged");
    const { controller, visible } = setup({
      crypto: {
        ...crypto,
        decryptStringAsync: () => Promise.reject(new Error("wrong key")),
      },
    });
    await controller.start();
    expect(controller.state.apiKey).toBe("missing");
    expect(visible()).toContain("cannot be decrypted");
  });
});

describe("opening a folder", () => {
  it("is refused without Git", async () => {
    const { controller, ready } = setup();
    await controller.start();
    ready(false);
    expect(controller.state.git).toBe(false);
    expect(await controller.openFolder(false)).toEqual({
      error: "git-missing",
    });
  });
});

const sessionId = "3b241101-e2bb-4255-8caf-4136c566a962";

/** A controller with the key and an open folder. */
async function withOpenProject() {
  const world = setup({ folder: "/project" });
  const { controller, children, ready } = world;
  await controller.start();
  ready();
  await controller.setApiKey(KEY);
  /** Answers the last request of the controller. */
  const answer = async (reply: object) => {
    await new Promise((resolve) => setImmediate(resolve));
    const request = toAgentMessageSchema.parse(children.at(-1)?.sent.at(-1));
    const requestId = "requestId" in request ? request.requestId : "";
    children.at(-1)?.emit("message", { ...reply, requestId });
  };
  const opening = controller.openFolder(false);
  await answer({
    type: "folder-opened",
    project: {
      id: sessionId,
      name: "project",
      copiedFiles: 1,
      skippedItems: 0,
    },
  });
  await opening;
  return { ...world, answer };
}

describe("closing", () => {
  const change = {
    path: "a.ts",
    isNew: true,
    conflict: false,
    leftOut: false,
    blocks: [],
  };
  const listed = (...changes: object[]) => ({
    type: "changes-listed",
    changes,
  });

  it("is allowed at once without a folder", () => {
    const { controller } = setup();
    expect(controller.canClose()).toBe(true);
  });

  it("is allowed at once when the last list was empty", async () => {
    const { controller, answer } = await withOpenProject();
    expect(controller.canClose()).toBe(false);
    const listing = controller.listChanges();
    await answer(listed());
    await listing;
    expect(controller.canClose()).toBe(true);
    // A turn changes the files: the list is no longer valid.
    controller.sendMessage("Change it");
    expect(controller.canClose()).toBe(false);
  });

  it("does not trust a list asked before the files changed", async () => {
    const { controller, children } = await withOpenProject();
    const listing = controller.listChanges();
    const request = children[0]?.sent.at(-1) as { requestId: string };
    controller.sendMessage("Change it");
    children[0]?.emit("message", {
      type: "turn-ended",
      sessionId,
      turn: { status: "done", message: "" },
      branches: [],
    });
    children[0]?.emit("message", {
      ...listed(),
      requestId: request.requestId,
    });
    await listing;
    expect(controller.state.turn?.status).toBe("done");
    expect(controller.canClose()).toBe(false);
  });

  it("asks with changes to decide, and insisting later is a yes", async () => {
    const { controller, answer } = await withOpenProject();
    const now = vi.spyOn(performance, "now").mockReturnValue(10_000);
    const closing = controller.requestClose();
    await answer(listed(change));
    expect(await closing).toBe(false);
    expect(controller.state.closing).toBe(true);

    // The second half of a double click.
    now.mockReturnValue(10_150);
    expect(controller.canClose()).toBe(false);
    expect(await controller.requestClose()).toBe(false);
    expect(controller.state.closing).toBe(true);

    now.mockReturnValue(12_000);
    expect(controller.canClose()).toBe(true);

    controller.resetClose();
    expect(controller.state.closing).toBe(false);
    expect(controller.canClose()).toBe(false);
  });

  it("asks if the agent crashed with changes left to decide", async () => {
    const { controller, children, answer } = await withOpenProject();
    const listing = controller.listChanges();
    await answer(listed(change));
    await listing;
    children[0]?.emit("exit", 1);
    expect(await controller.requestClose()).toBe(false);
    expect(controller.state.closing).toBe(true);
  });

  it("asks if a turn starts during the check", async () => {
    const { controller, children } = await withOpenProject();
    const closing = controller.requestClose();
    await new Promise((resolve) => setImmediate(resolve));
    const request = children[0]?.sent.at(-1) as { requestId: string };
    controller.sendMessage("Change it");
    children[0]?.emit("message", {
      ...listed(),
      requestId: request.requestId,
    });
    expect(await closing).toBe(false);
    expect(controller.state.closing).toBe(true);
  });
});

describe("writing in a file", () => {
  const written = {
    type: "file-read",
    file: { kind: "text", content: "mine", origins: [] },
  };

  it("makes the known list of changes old", async () => {
    const { controller, answer } = await withOpenProject();
    const listing = controller.listChanges();
    await answer({ type: "changes-listed", changes: [] });
    await listing;
    expect(controller.canClose()).toBe(true);
    const writing = controller.writeFile("a.ts", "", "mine");
    // At once: the window could be closed while it is being saved.
    expect(controller.canClose()).toBe(false);
    await answer(written);
    expect(await writing).toEqual(written.file);
    expect(controller.canClose()).toBe(false);
  });

  it("is refused during a turn", async () => {
    const { controller, children } = await withOpenProject();
    controller.sendMessage("Change it");
    const sent = children[0]?.sent.length;
    expect(await controller.writeFile("a.ts", "", "mine")).toEqual({
      kind: "error",
      error: "turn-running",
    });
    expect(children[0]?.sent).toHaveLength(sent ?? 0);
  });
});

describe("a turn", () => {
  const step = {
    id: "step-1",
    status: "pending",
    prompt: "Change it",
    entries: [],
    costUsd: null,
  };

  async function withProject() {
    const world = setup();
    await world.controller.start();
    world.ready();
    await world.controller.setApiKey(KEY);
    const opening = world.controller.openFolder(false);
    await opening;
    return world;
  }

  it("cannot start without an open folder", async () => {
    const { controller } = await withProject();
    expect(controller.sendMessage("hello")).toEqual({ error: "no-project" });
  });

  it("fails, with its step, if the agent stops", async () => {
    const { controller, children } = await withOpenProject();

    expect(controller.sendMessage("Change it")).toEqual({ error: null });
    expect(controller.sendMessage("Again")).toEqual({ error: "turn-running" });
    expect(await controller.openFolder(false)).toEqual({
      error: "turn-running",
    });
    children[0]?.emit("message", { type: "step", sessionId, step });
    children[0]?.emit("exit", 1);

    expect(controller.state.turn?.status).toBe("failed");
    expect(controller.state.steps.map((s) => s.status)).toEqual(["failed"]);
  });
});

describe("starting again from a step", () => {
  const step = (id: string, status = "done") => ({
    id,
    status,
    prompt: null,
    entries: [],
    costUsd: null,
  });
  const done = { status: "done", message: "" };

  /** An open project with a finished turn of three steps. */
  async function withSteps() {
    const world = await withOpenProject();
    const { controller, children } = world;
    const emit = (message: object) =>
      children[0]?.emit("message", { ...message, sessionId });
    const ids = () => controller.state.steps.map(({ id }) => id);
    controller.sendMessage("Change it");
    for (const id of ["1", "2", "3"]) emit({ type: "step", step: step(id) });
    emit({ type: "turn-ended", turn: done, branches: [] });
    return { ...world, emit, ids };
  }

  it("shows the new branch in place of the steps after it", async () => {
    const { controller, answer, emit, ids } = await withSteps();
    const starting = controller.restartFrom("2", [], false);
    // Nothing else may start in the meantime, and nothing moves yet.
    expect(controller.sendMessage("Again")).toEqual({ error: "turn-running" });
    expect(ids()).toEqual(["1", "2", "3"]);
    await answer({ type: "restarting" });
    expect(await starting).toEqual({ error: null });
    expect(ids()).toEqual(["1"]);
    emit({ type: "step", step: step("4") });
    emit({ type: "turn-ended", turn: done, branches: [] });
    expect(ids()).toEqual(["1", "4"]);
    expect(controller.state.turn).toEqual(done);
  });

  it("shows the old branch again if the first step does not succeed", async () => {
    const { controller, answer, emit, ids } = await withSteps();
    const starting = controller.restartFrom("2", [], false);
    await answer({ type: "restarting" });
    await starting;
    emit({ type: "step", step: step("4", "pending") });
    emit({ type: "step", step: step("4", "failed") });
    const failed = { status: "failed", message: "overloaded" };
    emit({ type: "turn-ended", turn: failed, branches: [] });
    expect(ids()).toEqual(["1", "2", "3"]);
    expect(controller.state.turn).toEqual(failed);
  });

  it("shows the old branch again if the agent stops", async () => {
    const { controller, children, answer, emit, ids } = await withSteps();
    const starting = controller.restartFrom("1", [], false);
    await answer({ type: "restarting" });
    await starting;
    emit({ type: "step", step: step("4", "pending") });
    children[0]?.emit("exit", 1);
    expect(ids()).toEqual(["1", "2", "3"]);
    expect(controller.state.turn?.status).toBe("failed");
  });

  it("changes nothing if it is refused", async () => {
    const { controller, answer, ids } = await withSteps();
    expect(await controller.restartFrom("9", [], false)).toEqual({
      error: "step-failed",
    });
    const starting = controller.restartFrom("2", [], false);
    await answer({ type: "request-failed", error: "accepted-later" });
    expect(await starting).toEqual({ error: "accepted-later" });
    expect(ids()).toEqual(["1", "2", "3"]);
    expect(controller.state.turn).toEqual(done);
  });
});

describe("testing an item", () => {
  const rule = { text: "return null;", mistakeIf: "present" } as const;
  const none = { mistake: 0, "no-mistake": 0, unusable: 0 };
  const test: ItemTest = {
    id: "t1",
    stepId: "s1",
    itemId: "i1",
    rule,
    status: "pending",
    verdict: null,
    repeats: 5,
    counts: { with: none, without: none },
    costUsd: 0,
    message: "",
  };
  const started = { type: "test-started", test };

  it("shows how it goes, and nothing else starts meanwhile", async () => {
    const { controller, children, answer } = await withOpenProject();
    const starting = controller.startTest("s1", "i1", rule);
    // Even before the agent has answered.
    expect(controller.sendMessage("Go")).toEqual({ error: "test-running" });
    await answer(started);
    expect(await starting).toEqual({ error: null });
    expect(controller.state.tests).toEqual([test]);
    const busy = { error: "test-running" };
    expect(await controller.startTest("s1", "i1", rule)).toEqual(busy);
    expect(await controller.restartFrom("s1", [], false)).toEqual(busy);
    expect(await controller.openFolder(true)).toEqual(busy);

    const done = { ...test, status: "done", verdict: "not-repeated" };
    children[0]?.emit("message", { type: "test", sessionId, test: done });
    expect(controller.state.tests).toEqual([done]);
    expect(controller.sendMessage("Go")).toEqual({ error: null });
    expect(await controller.startTest("s1", "i1", rule)).toEqual({
      error: "turn-running",
    });
  });

  it("keeps the latest news if they come before the answer", async () => {
    const { controller, children, answer } = await withOpenProject();
    const starting = controller.startTest("s1", "i1", rule);
    const done = { ...test, status: "done", verdict: "inconclusive" };
    children[0]?.emit("message", { type: "test", sessionId, test: done });
    await answer(started);
    await starting;
    expect(controller.state.tests).toEqual([done]);
  });

  it("can start again after a refusal", async () => {
    const { controller, answer } = await withOpenProject();
    const starting = controller.startTest("s1", "i1", rule);
    await answer({ type: "request-failed", error: "rule-not-met" });
    expect(await starting).toEqual({ error: "rule-not-met" });
    expect(controller.state.tests).toEqual([]);
    expect(controller.sendMessage("Go")).toEqual({ error: null });
  });

  it("fails if the agent stops, and the result stays", async () => {
    const { controller, children, answer } = await withOpenProject();
    const starting = controller.startTest("s1", "i1", rule);
    await answer(started);
    await starting;
    children[0]?.emit("exit", 1);
    expect(controller.state.tests).toMatchObject([
      {
        id: "t1",
        status: "failed",
        message: "The agent stopped during the test.",
      },
    ]);
  });
});
