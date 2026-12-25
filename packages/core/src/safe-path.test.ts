import { mkdir, realpath, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveInside, UnsafePathError } from "./safe-path.js";
import {
  canLinkFiles,
  linkDirectory,
  makeTempDir,
  removeDir,
  writeFiles,
} from "./test-helpers.js";

const fileLinks = await canLinkFiles();

// Invariant 5: the agent never reads or writes outside the open folder.
describe("resolveInside", () => {
  let base: string;
  let root: string;
  let outside: string;

  beforeEach(async () => {
    base = await realpath(await makeTempDir());
    root = join(base, "project");
    outside = join(base, "outside");
    await writeFiles(root, {
      "src/app.ts": "app",
      ".git/config": "",
      ".env": "KEY=1",
    });
    await writeFiles(outside, { "secret.txt": "secret" });
  });

  afterEach(async () => {
    await removeDir(base);
  });

  const rejects = async (path: string) => {
    await expect(resolveInside(root, path)).rejects.toThrow(UnsafePathError);
  };

  it("resolves existing and new files", async () => {
    await expect(resolveInside(root, "src/app.ts")).resolves.toBe(
      join(root, "src", "app.ts"),
    );
    await expect(resolveInside(root, "./src/app.ts")).resolves.toBe(
      join(root, "src", "app.ts"),
    );
    await expect(resolveInside(root, "new/dir/file.ts")).resolves.toBe(
      join(root, "new", "dir", "file.ts"),
    );
  });

  it.each([
    "..",
    "../outside/secret.txt",
    "src/../../outside/secret.txt",
    "src\\..\\..\\x",
    "src/..",
  ])("rejects parent directories: %s", rejects);

  it.each([
    "/etc/passwd",
    "\\Windows\\win.ini",
    "C:\\Windows\\win.ini",
    "c:/x",
    "C:x",
    "\\\\server\\share\\x",
  ])("rejects absolute and drive paths: %s", rejects);

  it.each(["", ".", "./", "src/app.ts/x", "a\0b"])(
    "rejects paths that are not a file: %j",
    rejects,
  );

  it.each([
    "src/app.ts:stream",
    "NUL",
    "src/con.txt",
    ".env.",
    ".env ",
    ".git./config",
  ])("rejects names Windows reads differently: %j", rejects);

  it.each([
    ".env",
    ".ENV",
    ".env.example",
    "config/server.pem",
    "tls.KEY",
    "id_rsa",
    "id_rsa.pub",
    ".npmrc",
    ".git/hooks/pre-commit",
    ".GIT/config",
    "node_modules/pkg/index.js",
  ])("rejects protected files: %s", rejects);

  it("rejects a link to a folder outside, also for new files", async () => {
    await linkDirectory(outside, join(root, "out"));

    await rejects("out");
    await rejects("out/secret.txt");
    await rejects("out/new.txt");
  });

  it("rejects a link to a protected folder", async () => {
    await linkDirectory(join(root, ".git"), join(root, "history"));

    await rejects("history/config");
  });

  it("rejects a broken link", async () => {
    await mkdir(join(outside, "gone"));
    await linkDirectory(join(outside, "gone"), join(root, "broken"));
    await removeDir(join(outside, "gone"));

    await rejects("broken");
    await rejects("broken/new.txt");
  });

  it("follows a link that stays inside", async () => {
    await linkDirectory(join(root, "src"), join(root, "alias"));

    await expect(resolveInside(root, "alias/app.ts")).resolves.toBe(
      join(root, "src", "app.ts"),
    );
  });

  it.skipIf(!fileLinks)(
    "rejects file links to outside or to secrets",
    async () => {
      await symlink(
        join(outside, "secret.txt"),
        join(root, "notes.txt"),
        "file",
      );
      await symlink(join(root, ".env"), join(root, "settings.txt"), "file");
      await symlink(
        join(outside, "not-yet.txt"),
        join(root, "later.txt"),
        "file",
      );

      await rejects("notes.txt");
      await rejects("settings.txt");
      await rejects("later.txt");
    },
  );

  it("rejects the short name Windows gives to .git", async ({ skip }) => {
    // Only where the volume creates 8.3 names.
    skip(
      !(await stat(join(root, "GIT~1")).catch(() => null)),
      "no short names on this volume",
    );

    await rejects("GIT~1/config");
  });
});
