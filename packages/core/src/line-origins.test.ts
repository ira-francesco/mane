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

/** The user writes in the editor. */
async function write(text: string, path = "a.ts"): Promise<void> {
  const file = join(folders.copy, path);
  const before = await readFile(file, "utf8");
  await writeFile(file, text);
  log.addUserEdit(sessionId, path, before, text);
}

/** Each line with who wrote it, `>` who moved it, `*` if the user changed it. */
async function origins(path = "a.ts", leaf = last): Promise<string[]> {
  const text = await readFile(join(folders.copy, path), "utf8");
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const found = lineOrigins(log, sessionId, leaf, path, text);
  expect(found).toHaveLength(lines.length);
  return found.map(({ stepId, movedAtStep, editedByUser }, index) => {
    const nameOf = (id: string | null) =>
      id === null ? "-" : (names.get(id) ?? "?");
    const moved = movedAtStep === null ? "" : `>${nameOf(movedAtStep)}`;
    const user = editedByUser ? "*" : "";
    return `${lines[index] ?? ""}: ${nameOf(stepId)}${moved}${user}`;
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

  const MOVED = "const total = prices.length;\nreturn total * rate;\n";

  it.each([
    [
      "down",
      [
        [MOVED, ""],
        ["z\n", `z\n${MOVED}`],
      ],
    ],
    [
      "up",
      [
        [MOVED, ""],
        ["a\n", `${MOVED}a\n`],
      ],
    ],
    // At that moment the lines are there twice.
    [
      "down, pasting first",
      [
        ["z\n", `z\n${MOVED}`],
        [`b\n${MOVED}`, "b\n"],
      ],
    ],
  ] as [string, [string, string][]][])(
    "keeps who wrote the lines a step moves %s",
    async (_, edits) => {
      await project({ "a.ts": "a\nm\nn\nb\nold\nc\nd\ne\nz\n" });
      await step("write", [["old\n", MOVED]]);
      await step("move", edits);
      const found = await origins();
      expect(found.filter((line) => line.includes("total"))).toEqual([
        "const total = prices.length;: write>move",
        "return total * rate;: write>move",
      ]);
      expect(found.filter((line) => !line.includes("total"))).toEqual(
        ["a", "m", "n", "b", "c", "d", "e", "z"].map((line) => `${line}: -`),
      );
    },
  );

  it("does not take short or repeated lines for moved ones", async () => {
    const long = "const total = prices.length;";
    await project({ "a.ts": `}\na\nb\nc\n${long}\nd\ne\nf\n` });
    await step("short", [
      ["}\na\n", "a\n"],
      ["f\n", "f\n}\n"],
    ]);
    expect((await origins()).at(-1)).toBe("}: short");
    // Cut once and pasted twice: neither is the moved one.
    await step("twice", [
      [`${long}\n`, ""],
      ["a\n", `${long}\na\n`],
      ["}\n", `}\n${long}\n`],
    ]);
    const found = await origins();
    expect([found[0], found.at(-1)]).toEqual([
      `${long}: twice`,
      `${long}: twice`,
    ]);
  });

  it("matches the lines of the user by likeness if they are more", async () => {
    await project({ "a.ts": "x\n" });
    await step("one", [["x", "const a = load(1);\nconst b = save(2);"]]);
    await writeFile(
      join(folders.original, "a.ts"),
      "// Mine\nconst a = load(10);\n\nconst b = save(20);\n",
    );
    await useOriginal(folders, "a.ts");
    expect(await origins()).toEqual([
      "// Mine: -*",
      "const a = load(10);: one*",
      ": -*",
      "const b = save(20);: one*",
    ]);
  });

  it("matches the lines of the user by likeness if they are fewer", async () => {
    await project({ "a.ts": "x\ny\nz\n" });
    await step("one", [["x", "const a = load(1);"]]);
    await step("two", [["y", "const b = save(2);"]]);
    await step("three", [["z", "log(done)"]]);
    await writeFile(
      join(folders.original, "a.ts"),
      "const b = save(20);\nsomething else\n",
    );
    await useOriginal(folders, "a.ts");
    expect(await origins()).toEqual([
      "const b = save(20);: two*",
      // Nothing like it: better no step than a wrong one.
      "something else: -*",
    ]);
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

  describe("with lines written by the user", () => {
    it("knows them in a file the agent never changed", async () => {
      await project({ "a.ts": "1\n2\n" });
      await write("1\nmine\n2\n");
      expect(await origins()).toEqual(["1: -", "mine: -*", "2: -"]);
    });

    it("knows them when the agent changes the file later", async () => {
      await project({ "a.ts": "1\n2\n" });
      await write("1\nmine\n2\n");
      await step("one", [["2", "two"]]);
      expect(await origins()).toEqual(["1: -", "mine: -*", "two: one"]);
      await step("two", [["mine", "yours"]]);
      expect(await origins()).toEqual(["1: -", "yours: two", "two: one"]);
    });

    it("does not take them for lines of a step that was undone", async () => {
      await project({ "a.ts": "a\n" });
      await step("one", [["a\n", "a\nfoo\n}\n"]]);
      const [block] = await blocks();
      await rejectBlock(folders, "a.ts", block?.id ?? "");
      await write("a\nmine\n}\n");
      expect(await origins()).toEqual(["a: -", "mine: -*", "}: -*"]);
    });

    it("keeps the step of the lines they correct or move", async () => {
      const long = "const total = prices.length;";
      await project({ "a.ts": "1\n2\n3\n4\n" });
      await step("one", [["1\n2", `${long}\ntwo`]]);
      await write(`Two!\n3\n4\n${long}\n`);
      expect(await origins()).toEqual([
        "Two!: one*",
        "3: -",
        "4: -",
        `${long}: one*`,
      ]);
    });

    it("forgets what the user takes back while typing", async () => {
      await project({ "a.ts": "1\n2\n" });
      await step("one", [["2", "two"]]);
      await write("1\ntwo?\n");
      await write("1\nsomething else\n");
      await write("1\ntwo\n");
      expect(await origins()).toEqual(["1: -", "two: one"]);
      expect(log.listFileRevisions(sessionId, last, "a.ts")).toHaveLength(2);
    });

    it("gives back their origin when a later change is rejected", async () => {
      await project({ "a.ts": "1\n2\n" });
      await write("1\nmine\n");
      const [mine] = await blocks();
      await acceptBlock(folders, "a.ts", mine?.id ?? "");
      await step("one", [["mine", "yours"]]);
      const [block] = await blocks();
      await rejectBlock(folders, "a.ts", block?.id ?? "");
      expect(await origins()).toEqual(["1: -", "mine: -*"]);
    });

    it("follows only the branch where they were written", async () => {
      await project({ "a.ts": "1\n2\n" });
      await write("1\n2\nroot\n");
      const root = await step("root", [["1", "one"]]);
      await write("one\n2\nroot\nshared\n");
      const left = await step("left", [["2", "left"]]);
      await write("one\nleft\nroot\nshared\nonly left\n");
      expect(await origins("a.ts", left)).toEqual([
        "one: root",
        "left: left",
        "root: -*",
        "shared: -*",
        "only left: -*",
      ]);
      await writeFile(join(folders.copy, "a.ts"), "one\n2\nroot\nshared\n");
      const right = await step("right", [["2", "right"]], { parentId: root });
      expect(await origins("a.ts", right)).toEqual([
        "one: root",
        "right: right",
        "root: -*",
        "shared: -*",
      ]);
    });
  });
});
