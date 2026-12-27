import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgentSession, restartTurn, runTurn } from "./agent/run-turn.js";
import { compareBranch, listBranches, switchBranch } from "./branches.js";
import { FakeModelClient } from "./model/fake-model-client.js";
import { SnapshotRepository } from "./snapshot-repo.js";
import { StepLog } from "./step-log.js";
import { makeTempDir, removeDir, writeFiles } from "./test-helpers.js";

const usage = { input_tokens: 100, output_tokens: 10 };
const edit = (id: string, old_text: string, new_text: string) => ({
  content: [
    {
      type: "tool_use",
      id,
      name: "edit_file",
      input: { path: "a.ts", old_text, new_text },
    },
  ],
  stop_reason: "tool_use",
  usage,
});
const says = (text: string) => ({
  content: [{ type: "text", text }],
  stop_reason: "end_turn",
  usage,
});

let base: string;
let workTree: string;
let log: StepLog;
let snapshots: SnapshotRepository;
let sessionId: string;

beforeEach(async () => {
  base = await makeTempDir();
  workTree = join(base, "copy");
  await mkdir(workTree);
  await writeFiles(workTree, { "a.ts": "one\r\n" });
  log = StepLog.open(join(base, "steps.db"));
  snapshots = await SnapshotRepository.open({
    dataDir: join(base, "git"),
    workTree,
  });
  sessionId = createAgentSession(log, base).id;
});

afterEach(async () => {
  log.close();
  await removeDir(base);
});

const options = (model: FakeModelClient) => ({
  sessionId,
  log,
  snapshots,
  model,
  workTree,
});

/** Every file of the working copy, byte for byte. */
const files = async () => {
  const names = (await readdir(workTree)).sort();
  const contents = await Promise.all(
    names.map((name) => readFile(join(workTree, name), "base64")),
  );
  return Object.fromEntries(names.map((name, i) => [name, contents[i]]));
};

/** Two branches: the first as left, with a file of its own added later. */
async function twoBranches() {
  await runTurn({
    ...options(new FakeModelClient([edit("1", "one", "two"), says("Two.")])),
    message: "Change it",
  });
  const [first, tip] = log.listSteps(sessionId);
  if (!first || !tip) throw new Error("Two steps expected");
  // What the user left after the turn: rejections, say.
  await writeFiles(workTree, { "kept.bin": new Uint8Array([0, 13, 10, 7]) });
  const left = await files();
  log.saveBranch(tip.id, await snapshots.save(), ["told"]);
  await restartTurn({
    ...options(new FakeModelClient([says("Another way.")])),
    stepId: first.id,
    changes: [],
  });
  const other = log.headStep(sessionId);
  if (!other) throw new Error("A head expected");
  return { tip, other, left, started: await files() };
}

describe("branches", { timeout: 30_000 }, () => {
  it("lists one for each way through the steps", async () => {
    const { tip, other } = await twoBranches();
    const branches = listBranches(log, sessionId);
    expect(branches.map((branch) => branch.tip.id)).toEqual([tip.id, other.id]);
    expect(branches.map((branch) => branch.path.length)).toEqual([2, 1]);
    expect(branches[1]?.origin.id).toBe(other.id);
  });

  it("switches back and forth, with the files of each byte for byte", async () => {
    const { tip, other, left, started } = await twoBranches();
    const saved = log.listSteps(sessionId);
    const go = (tipId: string, notices: string[]) =>
      switchBranch({ log, snapshots, sessionId, tipId, notices });

    await expect(go(tip.id, ["new"])).resolves.toEqual(["told"]);
    expect(await files()).toEqual(left);
    expect(log.headStep(sessionId)?.id).toBe(tip.id);

    await expect(go(other.id, ["told"])).resolves.toEqual(["new"]);
    expect(await files()).toEqual(started);
    expect(log.headStep(sessionId)?.id).toBe(other.id);
    // Invariant 2.
    expect(log.listSteps(sessionId)).toEqual(saved);
  });

  it("goes on from the branch switched to", async () => {
    const { tip } = await twoBranches();
    await switchBranch({
      log,
      snapshots,
      sessionId,
      tipId: tip.id,
      notices: [],
    });
    const model = new FakeModelClient([says("Yes.")]);
    await runTurn({ ...options(model), message: "Sure?" });
    const sent = JSON.stringify(model.requests[0]);
    expect(sent).toContain("Two.");
    expect(sent).not.toContain("Another way.");
    expect(listBranches(log, sessionId)).toHaveLength(2);
  });

  it("compares the files without moving anything", async () => {
    const { tip, started } = await twoBranches();
    const tipId = tip.id;
    await expect(
      compareBranch({ log, snapshots, sessionId, tipId }),
    ).resolves.toEqual([
      { path: "a.ts", current: "one\r\n", other: "two\r\n", binary: false },
      { path: "kept.bin", current: null, other: null, binary: true },
    ]);
    expect(await files()).toEqual(started);
    await rm(join(workTree, "a.ts"));
    const [gone] = await compareBranch({ log, snapshots, sessionId, tipId });
    expect(gone).toMatchObject({ current: null, other: "two\r\n" });
  });

  it("refuses what is not another branch", async () => {
    const { other, started } = await twoBranches();
    for (const tipId of [other.id, "missing"]) {
      await expect(
        switchBranch({ log, snapshots, sessionId, tipId, notices: [] }),
      ).rejects.toThrow("Unknown branch");
    }
    expect(await files()).toEqual(started);
  });

  it("knows what was accepted that a branch does not have", async () => {
    const { tip, other } = await twoBranches();
    expect(log.hasAcceptedOutside(tip.id)).toBe(false);
    log.addAcceptance(sessionId, "a.ts");
    expect(log.hasAcceptedOutside(tip.id)).toBe(true);
    expect(log.hasAcceptedOutside(other.id)).toBe(false);
  });
});
