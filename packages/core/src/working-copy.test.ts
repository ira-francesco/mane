import { chmod, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  canLinkFiles,
  linkDirectory,
  makeTempDir,
  removeDir,
  writeFiles,
} from "./test-helpers.js";
import {
  createWorkingCopy,
  MAX_FILE_BYTES,
  type SkipReason,
} from "./working-copy.js";

const fileLinks = await canLinkFiles();

describe("createWorkingCopy", () => {
  let base: string;
  let source: string;
  let destination: string;

  beforeEach(async () => {
    base = await makeTempDir();
    source = join(base, "project");
    destination = join(base, "data", "copy");
  });

  afterEach(async () => {
    await removeDir(base);
  });

  /** Every file in the copy, as sorted `/` paths. */
  async function filesIn(directory: string): Promise<string[]> {
    const entries = await readdir(directory, {
      recursive: true,
      withFileTypes: true,
    });
    return entries
      .filter((entry) => !entry.isDirectory())
      .map((entry) =>
        join(entry.parentPath, entry.name).slice(directory.length + 1),
      )
      .map((path) => path.replaceAll("\\", "/"))
      .sort();
  }

  it("copies files byte for byte and reports them", async () => {
    const binary = new Uint8Array([0, 255, 13, 10, 10, 0]);
    await writeFiles(source, {
      "crlf.txt": "a\r\nb\n",
      "src/deep/data.bin": binary,
    });

    const report = await createWorkingCopy(source, destination);

    expect(report.copied).toEqual(["crlf.txt", "src/deep/data.bin"]);
    expect(await filesIn(destination)).toEqual(report.copied);
    expect(await readFile(join(destination, "crlf.txt"), "utf8")).toBe(
      "a\r\nb\n",
    );
    expect(
      new Uint8Array(await readFile(join(destination, "src/deep/data.bin"))),
    ).toEqual(binary);
  });

  it("leaves out secrets, .git and node_modules", async () => {
    const excluded: Record<string, SkipReason> = {
      ".env": "secret",
      ".env.local": "secret",
      "certs/a.pem": "secret",
      "certs/b.key": "secret",
      "ssh/id_rsa": "secret",
      ".npmrc": "secret",
      ".git": "git",
      node_modules: "dependencies",
      "sub/node_modules": "dependencies",
    };
    await writeFiles(source, {
      ".env": "KEY=1",
      ".env.local": "KEY=2",
      "certs/a.pem": "",
      "certs/b.key": "",
      "ssh/id_rsa": "",
      ".npmrc": "",
      ".git/config": "",
      "node_modules/pkg/index.js": "",
      "sub/node_modules/pkg/index.js": "",
      "keep.ts": "",
    });

    const report = await createWorkingCopy(source, destination);

    expect(await filesIn(destination)).toEqual(["keep.ts"]);
    expect(
      Object.fromEntries(report.skipped.map((s) => [s.path, s.reason])),
    ).toEqual(excluded);
  });

  it("follows .gitignore files, nested ones and negations included", async () => {
    await writeFiles(source, {
      // BOM and CRLF, as some Windows editors save it.
      ".gitignore": "\uFEFF*.log\r\n/build/\r\nout/\r\n!keep.log\r\n",
      "a.log": "",
      "keep.log": "",
      "build/x.js": "",
      out: "a file, not the ignored directory",
      "src/build/y.js": "",
      "src/.gitignore": "!debug.log\nlocal.ts\n",
      "src/debug.log": "",
      "src/local.ts": "",
      "local.ts": "",
    });

    await createWorkingCopy(source, destination);

    expect(await filesIn(destination)).toEqual([
      ".gitignore",
      "keep.log",
      "local.ts",
      "out",
      "src/.gitignore",
      "src/build/y.js",
      "src/debug.log",
    ]);
  });

  it("does not let .gitignore bring back a secret", async () => {
    await writeFiles(source, { ".gitignore": "!.env\n", ".env": "KEY=1" });

    await createWorkingCopy(source, destination);

    expect(await filesIn(destination)).toEqual([".gitignore"]);
  });

  it("leaves out files over the size limit", async () => {
    await writeFiles(source, {
      "limit.txt": new Uint8Array(MAX_FILE_BYTES),
      "over.txt": new Uint8Array(MAX_FILE_BYTES + 1),
    });

    const report = await createWorkingCopy(source, destination);

    expect(report.copied).toEqual(["limit.txt"]);
    expect(report.skipped).toEqual([{ path: "over.txt", reason: "too-large" }]);
  });

  it("does not follow directory links", async () => {
    await writeFiles(source, { "a.ts": "" });
    await writeFiles(join(base, "outside"), { "secret.txt": "secret" });
    await linkDirectory(join(base, "outside"), join(source, "linked"));

    const report = await createWorkingCopy(source, destination);

    expect(await filesIn(destination)).toEqual(["a.ts"]);
    expect(report.skipped).toEqual([{ path: "linked", reason: "symlink" }]);
  });

  it.skipIf(!fileLinks)("does not follow file links", async () => {
    await writeFiles(source, { "a.ts": "" });
    await writeFiles(base, { "secret.txt": "secret" });
    await symlink(join(base, "secret.txt"), join(source, "linked.txt"), "file");

    const report = await createWorkingCopy(source, destination);

    expect(await filesIn(destination)).toEqual(["a.ts"]);
    expect(report.skipped).toEqual([{ path: "linked.txt", reason: "symlink" }]);
  });

  it("makes read-only files writable in the copy and leaves the original alone", async () => {
    await writeFiles(source, { "a.ts": "original" });
    await chmod(join(source, "a.ts"), 0o444);

    await createWorkingCopy(source, destination);
    await writeFile(join(destination, "a.ts"), "changed");

    expect(await readFile(join(source, "a.ts"), "utf8")).toBe("original");
    await chmod(join(source, "a.ts"), 0o644);
  });

  it("refuses a destination inside the project, or around it", async () => {
    await writeFiles(source, { "a.ts": "" });

    await expect(
      createWorkingCopy(source, join(source, "copy")),
    ).rejects.toThrow("contain");
    await expect(createWorkingCopy(source, base)).rejects.toThrow("contain");
    expect(await filesIn(source)).toEqual(["a.ts"]);
  });

  it("refuses a destination that is not empty", async () => {
    await writeFiles(source, { "a.ts": "new" });
    await writeFiles(destination, { "a.ts": "old" });

    await expect(createWorkingCopy(source, destination)).rejects.toThrow(
      "not empty",
    );
    expect(await readFile(join(destination, "a.ts"), "utf8")).toBe("old");
  });
});
