// The files of a working copy, as the interface shows them. Same rules as the
// tools of the agent: nothing outside the folder, nothing protected.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { isUnsupportedName, protectedReason } from "./exclusions.js";
import { resolveInside } from "./safe-path.js";
import { decodeText, stripBom } from "./tools/tool.js";

/**
 * Relative paths with `/` separators, in a stable order. Links are not listed
 * nor followed.
 */
export async function listFiles(root: string): Promise<string[]> {
  const folder = await realpath(root);
  const files: string[] = [];
  async function walk(prefix: string): Promise<void> {
    const entries = await readdir(join(folder, prefix), {
      withFileTypes: true,
    });
    entries.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const entry of entries) {
      if (protectedReason(entry.name) !== null) continue;
      if (isUnsupportedName(entry.name)) continue;
      const path = prefix + entry.name;
      if (entry.isDirectory()) await walk(`${path}/`);
      else if (entry.isFile()) files.push(path);
    }
  }
  await walk("");
  return files;
}

export type FileContent =
  { kind: "text"; content: string } | { kind: "binary" };

/** `path` is relative to `root`. Throws `UnsafePathError` if not allowed. */
export async function readProjectFile(
  root: string,
  path: string,
): Promise<FileContent> {
  const file = await resolveInside(root, path);
  if (!(await stat(file)).isFile()) throw new Error("Not a file");
  const text = decodeText(await readFile(file));
  return text === null
    ? { kind: "binary" }
    : { kind: "text", content: stripBom(text) };
}
