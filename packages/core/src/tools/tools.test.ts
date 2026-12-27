import { readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  linkDirectory,
  makeTempDir,
  removeDir,
  writeFiles,
} from "../test-helpers.js";
import { executeTool, toolDefinitions } from "./index.js";
import { MAX_READ_BYTES } from "./read-file.js";
import { MAX_RESULTS } from "./search.js";

let base: string;
let root: string;

beforeEach(async () => {
  base = await realpath(await makeTempDir());
  root = join(base, "copy");
  await writeFiles(root, { "src/app.ts": "const a = 1;\nconst b = 2;\n" });
});

afterEach(async () => {
  await removeDir(base);
});

const read = (path: string) => executeTool(root, "read_file", { path });
const search = (query: string) => executeTool(root, "search", { query });
const edit = (path: string, old_text: string, new_text: string) =>
  executeTool(root, "edit_file", { path, old_text, new_text });
const contentOf = (path: string) => readFile(join(root, path), "utf8");

const binaries = {
  "zero.bin": new Uint8Array([97, 0, 98]),
  "latin1.txt": new Uint8Array([99, 97, 102, 0xe9]),
};

describe("tool definitions", () => {
  it("describes the three tools with strict object schemas", () => {
    expect(toolDefinitions.map((tool) => tool.name)).toEqual([
      "read_file",
      "search",
      "edit_file",
    ]);
    for (const { input_schema } of toolDefinitions) {
      expect(input_schema).toMatchObject({
        type: "object",
        additionalProperties: false,
      });
      expect(input_schema).not.toHaveProperty("$schema");
    }
    expect(toolDefinitions[2]?.input_schema.required).toEqual([
      "path",
      "old_text",
      "new_text",
    ]);
  });
});

describe("executeTool", () => {
  it.each([
    ["read_file", {}],
    ["read_file", null],
    ["read_file", { path: 3 }],
    ["read_file", { path: "src/app.ts", extra: true }],
    ["search", { query: "" }],
    ["search", { query: "a\nb" }],
    ["edit_file", { path: "src/app.ts", old_text: "a" }],
    ["delete_file", { path: "src/app.ts" }],
  ])("returns an error for invalid calls: %s %j", async (name, input) => {
    await expect(executeTool(root, name, input)).resolves.toMatchObject({
      isError: true,
    });
  });

  // Invariant 5: the agent never reads or writes outside the open folder.
  it("cannot reach outside the folder or secrets", async () => {
    await writeFiles(base, { "outside/secret.txt": "TOKEN" });
    await writeFiles(root, { ".env": "TOKEN" });
    await linkDirectory(join(base, "outside"), join(root, "link"));

    for (const path of ["../outside/secret.txt", "link/secret.txt", ".env"]) {
      await expect(read(path)).resolves.toMatchObject({ isError: true });
      await expect(edit(path, "TOKEN", "x")).resolves.toMatchObject({
        isError: true,
      });
    }
    await expect(edit("link/new.txt", "", "x")).resolves.toMatchObject({
      isError: true,
    });
    await expect(search("TOKEN")).resolves.toEqual({
      content: "No matches.",
      isError: false,
    });
    expect(await readdir(join(base, "outside"))).toEqual(["secret.txt"]);
  });

  it("does not reveal where the working copy is", async () => {
    for (const path of [
      "missing.ts",
      "src",
      "a".repeat(5000),
      "src/app.ts/x",
    ]) {
      const result = await read(path);

      expect(result.isError).toBe(true);
      expect(result.content).not.toContain(base);
    }
  });
});

describe("read_file", () => {
  it("returns the exact content, without the byte order mark", async () => {
    await writeFiles(root, { "bom.txt": "\uFEFFone\r\ntwo" });

    await expect(read("bom.txt")).resolves.toEqual({
      content: "one\r\ntwo",
      isError: false,
      source: "bom.txt",
    });
  });

  it.each(Object.keys(binaries))("refuses binary files: %s", async (path) => {
    await writeFiles(root, binaries);

    await expect(read(path)).resolves.toEqual({
      content: `Binary file: ${path}`,
      isError: true,
    });
  });

  it("refuses files over the limit", async () => {
    await writeFiles(root, {
      "limit.txt": "a".repeat(MAX_READ_BYTES),
      "over.txt": "a".repeat(MAX_READ_BYTES + 1),
    });

    await expect(read("limit.txt")).resolves.toMatchObject({ isError: false });
    await expect(read("over.txt")).resolves.toMatchObject({ isError: true });
  });
});

describe("search", () => {
  it("returns path, line and text in a stable order", async () => {
    await writeFiles(root, {
      "b.ts": "\uFEFFconst x = 1;",
      "a/z.ts": "// \r\nconst y = 2;\r\n",
    });

    await expect(search("const")).resolves.toEqual({
      content: [
        "a/z.ts:2: const y = 2;",
        "b.ts:1: const x = 1;",
        "src/app.ts:1: const a = 1;",
        "src/app.ts:2: const b = 2;",
      ].join("\n"),
      isError: false,
    });
  });

  it("takes the query literally and case-sensitively", async () => {
    await writeFiles(root, { "a.ts": "User.*\nuser" });

    await expect(search("User.*")).resolves.toMatchObject({
      content: "a.ts:1: User.*",
    });
    await expect(search("USER")).resolves.toMatchObject({
      content: "No matches.",
    });
  });

  it("skips binary files", async () => {
    await writeFiles(root, binaries);

    await expect(search("caf")).resolves.toMatchObject({
      content: "No matches.",
    });
  });

  it("stops at the result limit and says so", async () => {
    await writeFiles(root, { "many.txt": "hit\n".repeat(MAX_RESULTS) });
    const exact = await search("hit");
    await writeFiles(root, { "more.txt": "hit" });
    const over = await search("hit");

    expect(exact.content.split("\n")).toHaveLength(MAX_RESULTS);
    expect(over.content.split("\n")).toHaveLength(MAX_RESULTS + 1);
    expect(over.content).toContain("only the first 50");
  });

  it("cuts long lines around the match", async () => {
    await writeFiles(root, {
      "min.js": `${"a".repeat(5000)}needle${"b".repeat(5000)}`,
    });

    const { content } = await search("needle");

    expect(content).toContain("needle");
    expect(content.length).toBeLessThan(250);
  });
});

describe("edit_file", () => {
  it("replaces the text and reports the change", async () => {
    const result = await edit(
      "./src\\app.ts",
      "const b = 2;",
      "const b = '$&';",
    );

    expect(result).toEqual({
      content: "Edited src/app.ts",
      isError: false,
      edit: {
        path: "src/app.ts",
        before: "const a = 1;\nconst b = 2;\n",
        after: "const a = 1;\nconst b = '$&';\n",
      },
    });
    expect(await contentOf("src/app.ts")).toBe(
      "const a = 1;\nconst b = '$&';\n",
    );
  });

  it.each([
    ["missing text", "const c", "not found"],
    ["repeated text", "const ", "more than once"],
  ])("changes nothing for %s", async (_, oldText, message) => {
    const result = await edit("src/app.ts", oldText, "x");

    expect(result.isError).toBe(true);
    expect(result.content).toContain(message);
    expect(await contentOf("src/app.ts")).toBe("const a = 1;\nconst b = 2;\n");
  });

  it("counts overlapping occurrences", async () => {
    await writeFiles(root, { "a.txt": "aaa" });

    await expect(edit("a.txt", "aa", "b")).resolves.toMatchObject({
      isError: true,
    });
  });

  it("creates a new file with its folders", async () => {
    const result = await edit("new/dir/file.ts", "", "export {};\n");

    expect(result.edit).toEqual({
      path: "new/dir/file.ts",
      before: null,
      after: "export {};\n",
    });
    expect(await contentOf("new/dir/file.ts")).toBe("export {};\n");
  });

  it("never overwrites a file with an empty old_text", async () => {
    await expect(edit("src/app.ts", "", "x")).resolves.toMatchObject({
      isError: true,
    });
    expect(await contentOf("src/app.ts")).toBe("const a = 1;\nconst b = 2;\n");
  });

  it("keeps CRLF and the byte order mark", async () => {
    await writeFiles(root, { "win.txt": "\uFEFFone\r\ntwo\r\nthree\r\n" });

    await edit("win.txt", "one\ntwo", "1\n2\nextra");

    expect(await contentOf("win.txt")).toBe(
      "\uFEFF1\r\n2\r\nextra\r\nthree\r\n",
    );
  });

  it("keeps CRLF when a single line becomes many", async () => {
    await writeFiles(root, { "win.txt": "one\r\ntwo\r\n" });

    await edit("win.txt", "two", "2\n3");

    expect(await contentOf("win.txt")).toBe("one\r\n2\r\n3\r\n");
  });

  it("does not convert files with mixed line endings", async () => {
    await writeFiles(root, { "mixed.txt": "one\r\ntwo\nthree" });

    await edit("mixed.txt", "two\nthree", "2\n3");

    expect(await contentOf("mixed.txt")).toBe("one\r\n2\n3");
  });

  it("refuses binary and missing files", async () => {
    await writeFiles(root, binaries);

    await expect(edit("zero.bin", "a", "b")).resolves.toMatchObject({
      isError: true,
    });
    await expect(edit("latin1.txt", "caf", "x")).resolves.toMatchObject({
      isError: true,
    });
    await expect(edit("missing.ts", "a", "b")).resolves.toMatchObject({
      isError: true,
    });
    expect(new Uint8Array(await readFile(join(root, "latin1.txt")))).toEqual(
      binaries["latin1.txt"],
    );
  });
});

describe("files and searches switched off", () => {
  const excluded = { files: ["src/old.ts"], queries: ["secret word"] };
  const run = (name: string, input: unknown) =>
    executeTool(root, name, input, excluded);

  beforeEach(async () => {
    await writeFiles(root, { "src/old.ts": "const a = 'hidden';\n" });
  });

  it("does not give a file back, however its path is written", async () => {
    const spellings = ["src/old.ts", "./src//old.ts", "src\\old.ts"];
    for (const path of spellings) {
      const result = await run("read_file", { path });
      expect(result.isError).toBe(true);
      expect(result.content).not.toContain("hidden");
    }
    // Only where names ignore case is this the same file.
    const upper = await run("read_file", { path: "SRC/OLD.ts" });
    expect(upper.content).not.toContain("hidden");
    expect((await run("read_file", { path: "src/app.ts" })).isError).toBe(
      false,
    );
  });

  it("leaves it out of every search", async () => {
    const { content } = await run("search", { query: "const a" });
    expect(content).toBe("src/app.ts:1: const a = 1;");
  });

  it("does not repeat a search switched off", async () => {
    const result = await run("search", { query: "secret word" });
    expect(result).toEqual({
      content: "This search is not available",
      isError: true,
    });
  });

  it("still lets the agent change the file", async () => {
    const input = { path: "src/old.ts", old_text: "hidden", new_text: "new" };
    expect((await run("edit_file", input)).isError).toBe(false);
  });

  it("goes on if a file switched off is not there", async () => {
    const gone = { files: ["gone.ts", "src/app.ts/x"], queries: [] };
    const result = await executeTool(
      root,
      "search",
      { query: "const a" },
      gone,
    );
    expect(result.isError).toBe(false);
  });

  it("names what was read with its real name", async () => {
    expect((await read("./src//app.ts")).source).toBe("src/app.ts");
  });
});
