import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GitNotFoundError,
  SnapshotRepository,
  findGit,
} from "./snapshot-repo.js";
import { makeTempDir, removeDir, writeFiles } from "./test-helpers.js";
import { createWorkingCopy } from "./working-copy.js";

/** Every file under `root` with its exact bytes. */
async function readAll(root: string): Promise<Record<string, string>> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files: Record<string, string> = {};
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = path.slice(root.length + 1).replaceAll("\\", "/");
    files[name] = (await readFile(path)).toString("base64");
  }
  return files;
}

// Invariant 3: going back to a step restores the files byte for byte.
describe("SnapshotRepository", { timeout: 30_000 }, () => {
  let base: string;
  let workTree: string;
  let dataDir: string;

  beforeEach(async () => {
    base = await makeTempDir();
    workTree = join(base, "copy");
    dataDir = join(base, "data");
    await mkdir(workTree);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await removeDir(base);
  });

  const open = () => SnapshotRepository.open({ dataDir, workTree });

  const initialFiles = {
    "crlf.txt": "one\r\ntwo\r\n",
    "lf.txt": "one\ntwo\n",
    "mixed.txt": "one\r\ntwo\nthree",
    "data.bin": new Uint8Array([0, 255, 13, 10, 0]),
    "ident.c": "// $Id$\n",
    "src/con spazi è.ts": "x",
    "gone-later.txt": "still here",
    ".gitignore": "*.log\n",
    "ignored.log": "ignored but saved",
  };

  /** Saves, changes everything, restores and compares. */
  async function expectRoundTrip(): Promise<void> {
    const repository = await open();
    const before = await readAll(workTree);
    const hash = await repository.save();

    await writeFiles(workTree, {
      "crlf.txt": "changed\n",
      "lf.txt": "changed\r\n",
      "ignored.log": "changed",
      "new.txt": "new",
      "new-dir/deep/new.log": "new and ignored",
    });
    await rm(join(workTree, "gone-later.txt"));
    await repository.restore(hash);

    expect(await readAll(workTree)).toEqual(before);
    await expect(readdir(workTree)).resolves.not.toContain("new-dir");
  }

  it("restores changed, new and deleted files byte for byte", async () => {
    await writeFiles(workTree, initialFiles);

    await expectRoundTrip();
  });

  it("ignores a .gitattributes that asks for conversions", async () => {
    await writeFiles(workTree, {
      ...initialFiles,
      ".gitattributes": [
        "* text=auto eol=lf ident",
        "*.c filter=upper",
        "lf.txt text eol=crlf",
        "mixed.txt working-tree-encoding=UTF-16",
        "",
      ].join("\n"),
    });

    await expectRoundTrip();
  });

  it("ignores the user's Git configuration", async () => {
    await writeFiles(base, {
      "user/gitconfig": [
        "[core]",
        "autocrlf = true",
        `hooksPath = ${join(base, "user", "hooks").replaceAll("\\", "/")}`,
        '[filter "upper"]',
        "clean = false",
        "required = true",
        "",
      ].join("\n"),
      "user/hooks/reference-transaction": "#!/bin/sh\nexit 1\n",
      "user/xdg/git/attributes": "* text eol=crlf\n",
    });
    vi.stubEnv("GIT_CONFIG_GLOBAL", join(base, "user", "gitconfig"));
    vi.stubEnv("XDG_CONFIG_HOME", join(base, "user", "xdg"));
    await writeFiles(workTree, initialFiles);

    await expectRoundTrip();
  });

  it("never changes the user's .git", async () => {
    const project = join(base, "project");
    await writeFiles(project, { "a.ts": "a\r\n" });
    const userGit = (...args: string[]) =>
      execFileSync("git", ["-C", project, ...args]);
    userGit("init", "--quiet");
    userGit("add", "-A");
    const before = await readAll(join(project, ".git"));
    // As if the app had been started from a Git hook of the project.
    vi.stubEnv("GIT_DIR", join(project, ".git"));
    vi.stubEnv("GIT_INDEX_FILE", join(project, ".git", "index"));
    await rm(workTree, { recursive: true });
    await createWorkingCopy(project, workTree);

    const repository = await open();
    const hash = await repository.save();
    await writeFiles(workTree, { "a.ts": "changed" });
    await repository.save();
    await repository.restore(hash);

    expect(await readAll(join(project, ".git"))).toEqual(before);
    expect(await readFile(join(workTree, "a.ts"), "utf8")).toBe("a\r\n");
  });

  it("moves between states in any order, also after reopening", async () => {
    await writeFiles(workTree, { a: "file" });
    const first = await (await open()).save();

    await rm(join(workTree, "a"));
    await writeFiles(workTree, { "a/b.txt": "now a folder" });
    const second = await (await open()).save();

    const repository = await open();
    await repository.restore(first);
    expect(await readAll(workTree)).toEqual({
      a: Buffer.from("file").toString("base64"),
    });
    await repository.restore(second);
    expect(Object.keys(await readAll(workTree))).toEqual(["a/b.txt"]);
  });

  it("writes an old state somewhere else, byte for byte", async () => {
    await writeFiles(workTree, initialFiles);
    const repository = await open();
    const saved = await repository.save();
    const before = await readAll(workTree);
    await writeFiles(workTree, { "lf.txt": "changed", "new.txt": "new" });
    const now = await readAll(workTree);

    const folder = join(base, "extracted");
    await repository.extract(saved, folder);

    expect(await readAll(folder)).toEqual(before);
    expect(await readAll(workTree)).toEqual(now);
    // Git still knows what is in the working copy.
    await repository.restore(saved);
    expect(await readAll(workTree)).toEqual(before);
    expect((await readdir(dataDir)).join()).not.toContain("extract");
  });

  it("keeps old states through garbage collection", async () => {
    await writeFiles(workTree, { "a.txt": "first" });
    const repository = await open();
    const first = await repository.save();
    await writeFiles(workTree, { "a.txt": "second" });
    await repository.save();

    execFileSync("git", [
      `--git-dir=${join(dataDir, "repo.git")}`,
      "gc",
      "--prune=now",
      "-q",
    ]);
    await repository.restore(first);

    expect(await readFile(join(workTree, "a.txt"), "utf8")).toBe("first");
  });

  it("recovers from a command that was interrupted", async () => {
    await writeFiles(workTree, { "a.txt": "a" });
    await open();
    await writeFile(join(dataDir, "repo.git", "index.lock"), "");

    await expect((await open()).save()).resolves.toMatch(/^[0-9a-f]+$/);
  });

  it("changes nothing for an unknown or malformed hash", async () => {
    await writeFiles(workTree, { "a.txt": "a" });
    const repository = await open();
    await repository.save();
    await writeFiles(workTree, { "new.txt": "new" });

    await expect(repository.restore("0".repeat(40))).rejects.toThrow();
    await expect(repository.restore("--help")).rejects.toThrow(
      "Not a snapshot hash",
    );
    expect(Object.keys(await readAll(workTree)).sort()).toEqual([
      "a.txt",
      "new.txt",
    ]);
  });

  it.runIf(process.platform === "win32")(
    "does not run a git.exe of the project",
    async () => {
      // Set by some terminals, it would hide the problem this test is about.
      vi.stubEnv("NoDefaultCurrentDirectoryInExePath", undefined);
      // Any program that is not Git would make the commands fail.
      const system = process.env.SystemRoot ?? "C:\\Windows";
      await copyFile(
        join(system, "System32", "where.exe"),
        join(workTree, "git.exe"),
      );

      await expect((await open()).save()).resolves.toMatch(/^[0-9a-f]+$/);
    },
  );

  it("explains how to get Git when it is missing", async () => {
    const gitPath = join(base, "no-such-git");

    await expect(
      SnapshotRepository.open({ dataDir, workTree, gitPath }),
    ).rejects.toThrow(GitNotFoundError);
  });

  it("refuses a repository inside the working copy", async () => {
    await expect(
      SnapshotRepository.open({ dataDir: join(workTree, "data"), workTree }),
    ).rejects.toThrow("contain");
  });
});

describe("findGit", () => {
  it("finds the installed Git", async () => {
    expect(await findGit(tmpdir())).toBe(true);
  });

  it("returns false when Git is not there", async () => {
    expect(await findGit(tmpdir(), join(tmpdir(), "no-such-git"))).toBe(false);
  });
});
