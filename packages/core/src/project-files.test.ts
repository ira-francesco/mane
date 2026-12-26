import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listFiles, readProjectFile } from "./project-files.js";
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
