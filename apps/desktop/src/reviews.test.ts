import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeModelClient, StepLog } from "@mane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openProject, workingCopyDir } from "./projects.js";
import {
  decideBlock,
  readNotices,
  sessionChanges,
  writeUserText,
} from "./reviews.js";
import { runSessionTurn, switchSessionBranch } from "./turns.js";

const usage = { input_tokens: 100, output_tokens: 10 };
const end = {
  content: [{ type: "text", text: "Done." }],
  stop_reason: "end_turn",
  usage,
};

let base: string;
let data: string;
let log: StepLog;
let sessionId: string;
let original: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "mane-reviews-"));
  data = join(base, "data");
  const project = join(base, "project");
  original = join(project, "a.ts");
  await mkdir(project);
  await writeFile(original, "one\n");
  log = StepLog.open(join(base, "steps.db"));
  sessionId = (await openProject(data, project, log)).id;
  await writeFile(join(workingCopyDir(data, sessionId), "a.ts"), "two\n");
});

afterEach(async () => {
  log.close();
  await rm(base, { recursive: true, force: true });
});

async function decide(decision: "accept" | "reject") {
  const [change] = await sessionChanges(data, log, sessionId);
  const [block] = change?.blocks ?? [];
  if (!block) throw new Error("No block.");
  await decideBlock(data, log, sessionId, "a.ts", block.id, decision);
}

function turn(
  model: FakeModelClient,
  ask: Parameters<typeof runSessionTurn>[0]["ask"] = "Go on",
) {
  return runSessionTurn({
    dataDir: data,
    log,
    sessionId,
    ask,
    model,
    signal: new AbortController().signal,
    onStep: () => undefined,
    logError: () => undefined,
  });
}

describe("decisions", { timeout: 30_000 }, () => {
  it("leave nothing to tell the model after accepting", async () => {
    await decide("accept");
    expect(await readFile(original, "utf8")).toBe("two\n");
    expect(await readNotices(data, sessionId)).toEqual([]);
  });

  it("tell the model, once, what was rejected", async () => {
    await decide("reject");
    expect(await readFile(original, "utf8")).toBe("one\n");

    const model = new FakeModelClient([end, end]);
    await turn(model);
    await turn(model);

    expect(JSON.stringify(model.requests[0]?.messages)).toContain(
      "Rejected in a.ts",
    );
    expect(await readNotices(data, sessionId)).toEqual([]);
    // Saved exactly as sent, and only once in the second request.
    const [step] = log.listSteps(sessionId);
    expect(step?.request).toEqual(model.requests[0]);
    const second = JSON.stringify(model.requests[1]?.messages);
    expect(second.split("Rejected in a.ts")).toHaveLength(2);
  });

  it("keep the notice if the turn does not reach the model", async () => {
    await decide("reject");
    await turn(new FakeModelClient([]));
    expect(await readNotices(data, sessionId)).toHaveLength(1);
  });
});

describe("what the user writes", { timeout: 30_000 }, () => {
  const MIXED = "\uFEFFone\r\ntwo\nthree\r\nfour";
  const copy = () => join(workingCopyDir(data, sessionId), "a.ts");
  const write = async (text: string) => {
    const before = (await readFile(copy(), "utf8")).replace(/^\uFEFF/, "");
    await writeUserText(data, log, sessionId, "a.ts", before, text);
  };
  const edit = (old_text: string, new_text: string) => ({
    content: [
      {
        type: "tool_use",
        id: "call-1",
        name: "edit_file",
        input: { path: "a.ts", old_text, new_text },
      },
    ],
    stop_reason: "tool_use",
    usage,
  });

  it("comes back byte for byte, and never reaches the original", async () => {
    await writeFile(copy(), MIXED);
    await write("one\nmine\ntwo\nthree\nfour");
    const first = await readFile(copy());
    expect(first.toString()).toBe("\uFEFFone\r\nmine\r\ntwo\nthree\r\nfour");

    await turn(new FakeModelClient([edit("two", "TWO"), end]));
    await write("one\nmine\nTWO\nthree\nfour\nlast");
    const left = await readFile(copy());

    // Back to the first step: it had what was written before it, no more.
    const [root] = log.listSteps(sessionId);
    const oldTip = log.headStep(sessionId)?.id ?? "";
    await turn(new FakeModelClient([end]), {
      stepId: root?.id ?? "",
      changes: [],
    });
    expect(await readFile(copy())).toEqual(first);

    await switchSessionBranch(data, log, sessionId, oldTip);
    expect(await readFile(copy())).toEqual(left);
    expect(await readFile(original, "utf8")).toBe("one\n");

    // Only a decision of the user changes it.
    await writeFile(copy(), "one\n");
    await write("one\nmine\n");
    await decide("accept");
    expect(await readFile(original, "utf8")).toBe("one\nmine\n");
  });

  it("is kept if the turn is cancelled", async () => {
    await write("mine\n");
    await turn(new FakeModelClient([]));
    expect(await readFile(copy(), "utf8")).toBe("mine\n");
  });

  it("is told to the agent once, without the text", async () => {
    await write("before the first step\n");
    expect(await readNotices(data, sessionId)).toEqual([]);
    await turn(new FakeModelClient([end]));
    await write("secret idea\n");
    await write("secret idea, again\n");
    const model = new FakeModelClient([end]);
    await turn(model);
    const sent = JSON.stringify(model.requests[0]?.messages);
    expect(sent.split("The user changed a.ts")).toHaveLength(2);
    expect(sent).not.toContain("secret idea");
    expect(await readNotices(data, sessionId)).toEqual([]);
  });

  it("is not called a change of the agent when it is rejected", async () => {
    await turn(new FakeModelClient([end]));
    await write("mine\n");
    await decide("reject");
    expect(await readFile(copy(), "utf8")).toBe("one\n");
    expect(await readNotices(data, sessionId)).toEqual([
      "The user changed a.ts. Read it again before editing it.",
    ]);
  });
});
