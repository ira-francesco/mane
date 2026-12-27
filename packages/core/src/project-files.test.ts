import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FileChangedError,
  keepLineEndings,
  listFiles,
  readProjectFile,
  writeProjectFile,
} from "./project-files.js";
import { UnsafePathError } from "./safe-path.js";
import {
  canLinkFiles,
  linkDirectory,
  makeTempDir,
  removeDir,
  writeFiles,
} from "./test-helpers.js";

const fileLinks = await canLinkFiles();

let base: string;
let root: string;

beforeEach(async () => {
  base = await makeTempDir();
  root = join(base, "copy");
  await writeFiles(base, { "secret.txt": "outside" });
  await writeFiles(root, {
    "b.ts": "b",
    "a/c.ts": "\uFEFFc",
    "image.bin": Uint8Array.from([1, 0, 2]),
    ".env": "SECRET=1",
    ".git/config": "",
  });
});

afterEach(async () => {
  await removeDir(base);
});

describe("listFiles", () => {
  it("lists the files, without protected ones and links", async () => {
    await mkdir(join(base, "elsewhere"));
    await writeFile(join(base, "elsewhere", "x.ts"), "x");
    await linkDirectory(join(base, "elsewhere"), join(root, "linked"));

    expect(await listFiles(root)).toEqual(["a/c.ts", "b.ts", "image.bin"]);
  });
});

describe("readProjectFile", () => {
  it("returns the text, without the byte order mark", async () => {
    expect(await readProjectFile(root, "a/c.ts")).toEqual({
      kind: "text",
      content: "c",
    });
  });

  it("does not return the bytes of a binary file", async () => {
    expect(await readProjectFile(root, "image.bin")).toEqual({
      kind: "binary",
    });
  });

  it.each(["../secret.txt", "a/../../secret.txt", ".env", ".git/config"])(
    "refuses %s",
    async (path) => {
      await expect(readProjectFile(root, path)).rejects.toThrow(
        UnsafePathError,
      );
    },
  );

  it("refuses an absolute path and a link that leads outside", async () => {
    await linkDirectory(base, join(root, "up"));
    for (const path of [join(base, "secret.txt"), "up/secret.txt"]) {
      await expect(readProjectFile(root, path)).rejects.toThrow(
        UnsafePathError,
      );
    }
  });

  it.skipIf(!fileLinks)("refuses a file link to outside", async () => {
    await symlink(join(base, "secret.txt"), join(root, "notes.txt"), "file");
    await expect(readProjectFile(root, "notes.txt")).rejects.toThrow(
      UnsafePathError,
    );
  });
});

describe("keepLineEndings", () => {
  it.each([
    ["LF", "a\nb\n", "a\nnew\nb\n", "a\nnew\nb\n"],
    ["CRLF", "a\r\nb\r\n", "a\nnew\nb\n", "a\r\nnew\r\nb\r\n"],
    [
      "both",
      "a\nb\r\nc\r\nd\ne\r\n",
      "a\nb\nnew\nd\ne\n",
      "a\nb\r\nnew\r\nd\ne\r\n",
    ],
    ["no last ending", "a\r\nb", "a\nb\nc", "a\r\nb\r\nc"],
    ["nothing left", "a\r\nb\r\n", "", ""],
    ["an empty file", "", "a\nb\n", "a\nb\n"],
  ])("keeps the ones of the file: %s", (_, before, typed, expected) => {
    expect(keepLineEndings(before, typed)).toBe(expected);
  });

  it("gives back the same bytes if nothing was typed", () => {
    for (const text of ["", "\r\n", "a\r\n\nb\n\r\n", "\n\r\nx"]) {
      const shown = text.replaceAll("\r\n", "\n");
      expect(keepLineEndings(text, shown)).toBe(text);
    }
  });
});

describe("writeProjectFile", () => {
  it("writes the text, and keeps the byte order mark", async () => {
    expect(await writeProjectFile(root, "a/c.ts", "c", "c\nmine")).toEqual({
      path: "a/c.ts",
      before: "\uFEFFc",
      after: "\uFEFFc\nmine",
    });
    expect(await readFile(join(root, "a/c.ts"), "utf8")).toBe("\uFEFFc\nmine");
  });

  it("does not write over a file that changed in the meantime", async () => {
    await expect(
      writeProjectFile(root, "b.ts", "older", "mine"),
    ).rejects.toThrow(FileChangedError);
    await expect(
      writeProjectFile(root, "image.bin", "", "mine"),
    ).rejects.toThrow(FileChangedError);
    expect(await readFile(join(root, "b.ts"), "utf8")).toBe("b");
  });

  it("writes only files of the folder that are there", async () => {
    for (const path of ["../secret.txt", ".env", ".git/config"]) {
      await expect(writeProjectFile(root, path, "", "x")).rejects.toThrow(
        UnsafePathError,
      );
    }
    await expect(writeProjectFile(root, "new.ts", "", "x")).rejects.toThrow();
    await linkDirectory(base, join(root, "linked"));
    await expect(
      writeProjectFile(root, "linked/secret.txt", "outside", "x"),
    ).rejects.toThrow(UnsafePathError);
    expect(await readFile(join(base, "secret.txt"), "utf8")).toBe("outside");
  });
});
