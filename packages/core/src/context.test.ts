import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  ITEM_CONTROLS,
  type ContextItem,
  type ItemChange,
  type Step,
} from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgentSession, runTurn } from "./agent/run-turn.js";
import {
  applyChanges,
  describeContext,
  previewRequest,
  valueAt,
} from "./context.js";
import type { RequestParams } from "./model/build-request.js";
import { traceRequest } from "./model/build-request.js";
import { FakeModelClient } from "./model/fake-model-client.js";
import type { ModelClient } from "./model/model-client.js";
import { SnapshotRepository } from "./snapshot-repo.js";
import { StepLog } from "./step-log.js";
import { makeTempDir, removeDir, writeFiles } from "./test-helpers.js";

const INPUT_TOKENS = 1237;
const usage = { input_tokens: INPUT_TOKENS, output_tokens: 10 };
const call = (id: string, name: string, input: unknown) => ({
  type: "tool_use",
  id,
  name,
  input,
});
const asks = (...content: unknown[]) => ({
  content,
  stop_reason: "tool_use",
  usage,
});
const says = (text: string) => ({
  content: [{ type: "text", text, citations: null }],
  stop_reason: "end_turn",
  usage,
});

let base: string;
let log: StepLog;
let sessionId: string;
let turn: (
  message: string,
  model: ModelClient,
  notice?: string,
) => Promise<unknown>;

beforeEach(async () => {
  base = await makeTempDir();
  const workTree = join(base, "copy");
  await mkdir(workTree);
  await writeFiles(workTree, { "a.ts": "const a = 1;\n".repeat(50) + "//x\n" });
  log = StepLog.open(join(base, "steps.db"));
  const snapshots = await SnapshotRepository.open({
    dataDir: join(base, "data"),
    workTree,
  });
  sessionId = createAgentSession(log, base).id;
  turn = (message, model, notice) =>
    runTurn({
      sessionId,
      message,
      model,
      log,
      snapshots,
      workTree,
      ...(notice !== undefined && { notice }),
    });
});

afterEach(async () => {
  log.close();
  await removeDir(base);
});

/** Two turns with every kind of item, and a failed step between them. */
async function conversation(): Promise<Step[]> {
  await turn(
    "Change a.ts",
    new FakeModelClient([
      asks(
        { type: "text", text: "Let me look." },
        call("t1", "read_file", { path: "a.ts" }),
        call("t2", "read_file", { path: "missing.ts" }),
        call("t3", "search", { query: "const" }),
      ),
      asks(
        call("t4", "edit_file", {
          path: "a.ts",
          old_text: "//x",
          new_text: "//y",
        }),
      ),
      says("Done."),
    ]),
  );
  await turn("Lost", {
    send: () => Promise.reject(new Error("overloaded")),
  });
  await turn(
    "Again",
    new FakeModelClient([says("Fine.")]),
    "The user rejected a change.",
  );
  return log.listSteps(sessionId);
}

/** The path of every simple value of the request. */
function leaves(value: unknown, path: (string | number)[] = []): string[] {
  if (typeof value !== "object" || value === null) {
    return [JSON.stringify(path)];
  }
  return Object.entries(value).flatMap(([key, part]) =>
    leaves(part, [...path, Array.isArray(value) ? Number(key) : key]),
  );
}

describe("describeContext", { timeout: 30_000 }, () => {
  it("gives every part of every request to exactly one owner", async () => {
    const steps = await conversation();
    expect(steps.map((step) => step.status)).toEqual([
      "done",
      "done",
      "done",
      "failed",
      "done",
    ]);
    const last = steps.at(-1);
    expect(new Set(last?.items.map((item) => item.kind))).toEqual(
      new Set<ContextItem["kind"]>([
        "instruction",
        "user",
        "assistant",
        "file",
        "search",
        "edit",
        "tool-error",
      ]),
    );
    expect(last?.items.map((item) => item.source)).toContain(
      "rejected-changes",
    );

    const settings = ["model", "max_tokens", "thinking", "tools"];
    for (const step of steps) {
      const owners = [
        ...settings.map((key) => [key]),
        ...describeContext(step).items.map((item) => item.path ?? []),
      ];
      // The message around several tool results is only a wrapper.
      const wrapperRoles = owners
        .filter((path) => path[2] === "content")
        .map((path) => JSON.stringify([...path.slice(0, 2), "role"]));
      for (const leaf of leaves(step.request)) {
        const found = owners.filter(
          (path) =>
            path.length > 0 &&
            leaf.startsWith(JSON.stringify(path).slice(0, -1)) &&
            [",", "]"].includes(leaf[JSON.stringify(path).length - 1] ?? ""),
        );
        expect([leaf, found.length]).toEqual([
          leaf,
          wrapperRoles.includes(leaf) ? 0 : 1,
        ]);
      }
    }
  });

  it("points at the content of the item", async () => {
    const step = (await conversation()).at(-1);
    if (!step) throw new Error("No step.");
    describeContext(step).items.forEach(({ itemId, path }, index) => {
      const item = step.items[index];
      expect(itemId).toBe(item?.id);
      const part = valueAt(step.request, path ?? []) as Record<string, unknown>;
      expect(part.content ?? part.text).toEqual(item?.content);
    });
  });

  it("splits the tokens of the API without losing any", async () => {
    const steps = await conversation();
    for (const step of steps) {
      const { items, settings } = describeContext(step);
      if (step.status === "failed") {
        // The API gave no answer: there is nothing to split.
        expect(settings.tokens).toBeNull();
        expect(items.every((item) => item.tokens === null)).toBe(true);
        continue;
      }
      const tokens = [settings, ...items].map((part) => part.tokens ?? -1);
      expect(Math.min(...tokens)).toBeGreaterThanOrEqual(0);
      expect(tokens.reduce((sum, part) => sum + part)).toBe(INPUT_TOKENS);
    }
    // The long file weighs more than the short message.
    const second = steps[1];
    if (!second) throw new Error("No step.");
    const { items } = describeContext(second);
    const tokensOf = (kind: ContextItem["kind"]) =>
      items[second.items.findIndex((item) => item.kind === kind)]?.tokens ?? 0;
    expect(tokensOf("file")).toBeGreaterThan(tokensOf("user") * 10);
  });

  it("gives no place to an empty answer of the model", async () => {
    await turn("One", new FakeModelClient([{ ...says(""), content: [] }]));
    await turn("Two", new FakeModelClient([says("Hello.")]));
    const step = log.listSteps(sessionId)[1];
    if (!step) throw new Error("No step.");
    const index = step.items.findIndex((item) => item.kind === "assistant");
    expect(describeContext(step).items[index]).toMatchObject({
      path: null,
      tokens: 0,
    });
  });

  it("refuses a step whose request was not made of its items", async () => {
    const step = (await conversation())[0];
    if (!step) throw new Error("No step.");
    const items = step.items.map((item) =>
      item.kind === "user" ? { ...item, content: "Something else" } : item,
    );
    expect(() => describeContext({ ...step, items })).toThrow("does not match");
  });
});

/** The rules of the API a changed request could break. */
function expectValid(request: ReturnType<typeof previewRequest>): void {
  const { messages, system } = request;
  expect(system).not.toEqual([]);
  expect(messages[0]?.role).toBe("user");
  expect(messages.at(-1)?.role).toBe("user");
  let waiting: string[] = [];
  for (const { role, content } of messages) {
    const answered: string[] = [];
    if (typeof content === "string") expect(content.trim()).not.toBe("");
    else {
      expect(content.length).toBeGreaterThan(0);
      for (const block of content) {
        if (block.type === "tool_result") answered.push(block.tool_use_id);
        if (block.type === "text") expect(block.text.trim()).not.toBe("");
      }
    }
    if (role === "user") {
      // Every call has its answer in the very next message.
      expect(answered).toEqual(waiting);
      waiting = [];
    } else {
      waiting = (typeof content === "string" ? [] : content).flatMap((block) =>
        block.type === "tool_use" ? [block.id] : [],
      );
    }
  }
  expect(waiting).toEqual([]);
}

describe("previewRequest", { timeout: 30_000 }, () => {
  async function lastStep(): Promise<Step> {
    const step = (await conversation()).at(-1);
    if (!step) throw new Error("No step.");
    return step;
  }
  const off = (itemId: string): ItemChange => ({ itemId, state: "off" });
  const edited = (itemId: string, text = "New text"): ItemChange => ({
    itemId,
    state: "edited",
    text,
  });

  it("allows or refuses every change on every kind of item", async () => {
    const step = await lastStep();
    const allowed: string[] = [];
    for (const item of step.items) {
      const { canTurnOff, canEdit } = ITEM_CONTROLS[item.kind];
      for (const [change, can] of [
        [off(item.id), canTurnOff],
        [edited(item.id), canEdit],
      ] as const) {
        if (!can) {
          expect(() => previewRequest(step, [change])).toThrow("cannot be");
          continue;
        }
        allowed.push(`${item.kind} ${change.state}`);
        const request = previewRequest(step, [change]);
        expectValid(request);
        // Only that item is different.
        const saved = step.request as RequestParams;
        const { places } = traceRequest(
          applyChanges(step.items, [change]),
          saved,
        );
        const path = places.get(item.id);
        if (change.state === "off" && item.kind === "instruction") {
          expect(path).toBeUndefined();
          expect(request).not.toHaveProperty("system");
          expect(request.messages).toEqual(
            (step.request as typeof request).messages,
          );
          continue;
        }
        const part = valueAt(request, path ?? []) as Record<string, unknown>;
        const key = "content" in part ? "content" : "text";
        expect(part[key]).toBe(
          change.state === "off" ? "[content removed]" : "New text",
        );
        part[key] = item.content;
        expect(request).toEqual(step.request);
      }
    }
    expect(new Set(allowed)).toEqual(
      new Set([
        "instruction off",
        "instruction edited",
        "user edited",
        "file off",
        "search off",
      ]),
    );
  });

  it("stays valid with every allowed change together", async () => {
    const step = await lastStep();
    const changes = step.items.flatMap((item) => {
      const { canTurnOff, canEdit } = ITEM_CONTROLS[item.kind];
      if (canTurnOff) return [off(item.id)];
      return canEdit ? [edited(item.id)] : [];
    });
    expect(changes.length).toBeGreaterThan(4);
    expectValid(previewRequest(step, changes));
  });

  it("changes neither the step nor, without changes, the request", async () => {
    const step = await lastStep();
    const file = step.items.find((item) => item.kind === "file");
    previewRequest(step, [off(file?.id ?? "")]);
    expect(log.getStep(step.id)).toEqual(step);
    expect(JSON.stringify(previewRequest(step, []))).toBe(
      JSON.stringify(step.request),
    );
    // The original text is kept next to the new one.
    const message = step.items.find((item) => item.kind === "user");
    expect(
      applyChanges(step.items, [edited(message?.id ?? "")]).find(
        (item) => item.id === message?.id,
      ),
    ).toEqual({ ...message, state: "edited", editedText: "New text" });
  });

  it("refuses an empty text, an unknown item and two changes", async () => {
    const step = await lastStep();
    const id = step.items.find((item) => item.kind === "user")?.id ?? "";
    expect(() => previewRequest(step, [edited(id, " \n")])).toThrow("a text");
    expect(() => previewRequest(step, [off("nothing")])).toThrow("Unknown");
    expect(() => previewRequest(step, [edited(id), edited(id)])).toThrow(
      "twice",
    );
  });
});

describe("the step an item entered at", { timeout: 30_000 }, () => {
  it("is the first step whose request holds it", async () => {
    const steps = await conversation();
    const last = steps.at(-1);
    const [first, second, third, failed] = steps;
    expect(
      last?.items.map((item) => [item.source, item.enteredAtStep]),
    ).toEqual([
      ["system-prompt", first?.id],
      ["message", first?.id],
      ["assistant", second?.id],
      ["a.ts", second?.id],
      ["missing.ts", second?.id],
      ["const", second?.id],
      ["assistant", third?.id],
      ["a.ts", third?.id],
      ["assistant", last?.id],
      ["rejected-changes", last?.id],
      ["message", last?.id],
    ]);
    // The message of the failed step was seen only there.
    expect(failed?.items.at(-1)).toMatchObject({
      content: "Lost",
      enteredAtStep: failed?.id,
    });
    // Not sent yet when they were made.
    expect(first?.newItems.every((item) => item.enteredAtStep === null)).toBe(
      true,
    );
  });
});
