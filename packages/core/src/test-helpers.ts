import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export async function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "mane-test-"));
}

export async function removeDir(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}

export async function writeFiles(
  root: string,
  files: Record<string, string | Uint8Array>,
): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

/** Directory link. A junction on Windows, which needs no special permission. */
export async function linkDirectory(
  target: string,
  path: string,
): Promise<void> {
  await symlink(target, path, "junction");
}

/** File links need Developer Mode or admin rights on Windows. */
export async function canLinkFiles(): Promise<boolean> {
  const directory = await makeTempDir();
  try {
    await writeFile(join(directory, "target"), "");
    await symlink(join(directory, "target"), join(directory, "link"), "file");
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EPERM")
      return false;
    throw error;
  } finally {
    await removeDir(directory);
  }
}
