import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lineOrigins } from "./line-origins.js";
import {
  acceptBlock,
  listChanges,
  rejectBlock,
  useOriginal,
  type ReviewFolders,
} from "./review.js";
import { StepLog } from "./step-log.js";
import { makeTempDir, removeDir, writeFiles } from "./test-helpers.js";
import { executeTool } from "./tools/index.js";

let base: string;
let folders: ReviewFolders;
let log: StepLog;
let sessionId: string;
/** The names used in the tests, by step id. */
let names: Map<string, string>;
let last: string | null;

beforeEach(async () => {
  base = await makeTempDir();
  folders = {
    base: join(base, "base"),
    copy: join(base, "copy"),
    original: join(base, "original"),
  };
  log = StepLog.open(join(base, "steps.db"));
  sessionId = log.createSession({ folder: base, model: "m", params: {} }).id;
  names = new Map();
  last = null;
});

afterEach(async () => {
  log.close();
  await removeDir(base);
});

async function project(files: Record<string, string>): Promise<void> {
  for (const folder of Object.values(folders) as string[]) {
    await writeFiles(folder, { "keep.txt": "", ...files });
  }
}

/** One step of the agent, with the real tool. `[old text, new text]` */
async function step(
  name: string,
  edits: [string, string][],
  { path = "a.ts", parentId = last } = {},
): Promise<string> {
  const { id } = log.createStep({
    sessionId,
    parentId,
    items: [],
    request: {},
    filesBefore: "a".repeat(40),
  });
  const done = [];
  for (const [old_text, new_text] of edits) {
    const input = { path, old_text, new_text };
    const result = await executeTool(folders.copy, "edit_file", input);
    if (!result.edit) throw new Error(result.content);
    done.push(result.edit);
  }
  log.completeStep(id, {
    status: "done",
    response: {},
    usage: null,
    newItems: [],
    filesAfter: "b".repeat(40),
    edits: done,
  });
  names.set(id, name);
  last = id;
  return id;
}

/** Each line with who wrote it; `*` if the user changed it afterwards. */
async function origins(path = "a.ts", leaf = last): Promise<string[]> {
  const text = await readFile(join(folders.copy, path), "utf8");
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const found = lineOrigins(log, leaf, path, text);
  expect(found).toHaveLength(lines.length);
  return found.map(({ stepId, editedByUser }, index) => {
    const name = stepId === null ? "-" : (names.get(stepId) ?? "?");
    return `${lines[index] ?? ""}: ${name}${editedByUser ? "*" : ""}`;
  });
}

async function blocks(path = "a.ts") {
  const changes = await listChanges(folders);
  return changes.find((change) => change.path === path)?.blocks ?? [];
}

describe("lineOrigins", () => {
  it("gives no step to a file the agent never changed", async () => {
    await project({ "a.ts": "1\n2\n" });
    expect(await origins()).toEqual(["1: -", "2: -"]);
    await step("one", [["", "new\n"]], { path: "b.ts" });
    expect(await origins()).toEqual(["1: -", "2: -"]);
    expect(await origins("b.ts")).toEqual(["new: one"]);
  });

  it("follows lines inserted, changed and deleted", async () => {
    await project({ "a.ts": "1\n2\n3\n4\n" });
    await step("insert", [["1\n", "1\nnew\n"]]);
    expect(await origins()).toEqual([
      "1: -",
      "new: insert",
      "2: -",
      "3: -",
      "4: -",
    ]);
    await step("change", [["3", "three"]]);
    await step("delete", [["2\n", ""]]);
    expect(await origins()).toEqual([
      "1: -",
      "new: insert",
      "three: change",
      "4: -",
    ]);
  });

  it("keeps the origin of lines moved by other edits", async () => {
    await project({ "a.ts": "1\n2\n" });
    await step("one", [["2", "two"]]);
    await step("two", [
      ["1\n", "a\nb\nc\n1\n"],
      ["b\n", ""],
    ]);
    expect(await origins()).toEqual(["a: two", "c: two", "1: -", "two: one"]);
  });

  it("gives a rewritten block only the lines that changed", async () => {
    await project({ "a.ts": "start\nkeep\nend\n" });
    await step("one", [["start\nkeep\nend", "START\nkeep\nEND"]]);
    expect(await origins()).toEqual(["START: one", "keep: -", "END: one"]);
  });

  it("does not blame a line for its ending", async () => {
    await project({ "a.ts": "1\n2", "crlf.ts": "1\r\n2\r\n" });
    await step("one", [["2", "2\n3"]]);
    expect(await origins()).toEqual(["1: -", "2: -", "3: one"]);
    await step("two", [["1\n2", "1\nnew\n2"]], { path: "crlf.ts" });
    expect(await origins("crlf.ts")).toEqual(["1: -", "new: two", "2: -"]);
  });

  it("does not change when a block is accepted", async () => {
    await project({ "a.ts": "1\n2\n" });
    await step("one", [["2", "two"]]);
    const [block] = await blocks();
    await acceptBlock(folders, "a.ts", block?.id ?? "");
    expect(await origins()).toEqual(["1: -", "two: one"]);
  });

  it("gives back the origin of the lines a rejection restores", async () => {
    await project({ "a.ts": "1\n2\n3\n4\n5\n" });
    await step("one", [["2", "two"]]);
    const [accepted] = await blocks();
    await acceptBlock(folders, "a.ts", accepted?.id ?? "");
    await step("two", [
      ["two", "TWO\nextra"],
      ["5", "five"],
    ]);
    const [rejected] = await blocks();
    await rejectBlock(folders, "a.ts", rejected?.id ?? "");
    const expected = ["1: -", "two: one", "3: -", "4: -", "five: two"];
    expect(await origins()).toEqual(expected);

    // Also when the agent goes on from there.
    await step("three", [["1", "one"]]);
    expect(await origins()).toEqual(["one: three", ...expected.slice(1)]);
  });

  it("marks the lines corrected or added by the user", async () => {
    await project({ "a.ts": "1\n2\n3\n" });
    await step("one", [["2", "two"]]);
    const [block] = await blocks();
    await acceptBlock(folders, "a.ts", block?.id ?? "");
    await step("two", [["3", "three"]]);
    // The user corrects the file on the disk, and takes it.
    await writeFile(join(folders.original, "a.ts"), "1\nTwo!\n3\nmine\n");
    await useOriginal(folders, "a.ts");
    const expected = ["1: -", "Two!: one*", "3: -", "mine: -*"];
    expect(await origins()).toEqual(expected);

    await step("three", [["mine", "mine\nyours"]]);
    expect(await origins()).toEqual([...expected, "yours: three"]);
  });

  it("starts again with a new file rejected and made again", async () => {
    await project({});
    await step("one", [["", "a\nb\n"]]);
    expect(await origins()).toEqual(["a: one", "b: one"]);
    const [block] = await blocks();
    await rejectBlock(folders, "a.ts", block?.id ?? "");
    await step("two", [["", "a\nc\n"]]);
    expect(await origins()).toEqual(["a: two", "c: two"]);
  });

  it("follows only the branch it is asked for", async () => {
    await project({ "a.ts": "1\n2\n" });
    const root = await step("root", [["1", "one"]]);
    const left = await step("left", [["2", "left"]]);
    // Back to the files of the root, as a new branch will do.
    await writeFile(join(folders.copy, "a.ts"), "one\n2\n");
    const right = await step("right", [["2", "right"]], { parentId: root });
    expect(await origins("a.ts", right)).toEqual(["one: root", "right: right"]);
    await writeFile(join(folders.copy, "a.ts"), "one\nleft\n");
    expect(await origins("a.ts", left)).toEqual(["one: root", "left: left"]);
  });
});
