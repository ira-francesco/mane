import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeModelClient, StepLog } from "@mane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openProject, workingCopyDir } from "./projects.js";
import { decideBlock, readNotices, sessionChanges } from "./reviews.js";
import { runSessionTurn } from "./turns.js";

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

function turn(model: FakeModelClient) {
  return runSessionTurn({
    dataDir: data,
    log,
    sessionId,
    message: "Go on",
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
