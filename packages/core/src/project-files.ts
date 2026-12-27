// The files of a working copy, as the interface shows them. Same rules as the
// tools of the agent: nothing outside the folder, nothing protected.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { diffArrays } from "diff";
import { isUnsupportedName, protectedReason } from "./exclusions.js";
import { resolveInside } from "./safe-path.js";
import { decodeText, nameIn, stripBom, type FileEdit } from "./tools/tool.js";
import { writeAtomic } from "./write-atomic.js";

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

/** The file is no longer the one the user was writing in. */
export class FileChangedError extends Error {
  override readonly name = "FileChangedError";

  constructor(path: string) {
    super(`The file changed in the meantime: ${path}`);
  }
}

/** Lines, and the endings between them: one less than the lines. */
function splitLines(text: string) {
  return {
    lines: text.split(/\r?\n/),
    endings: text.match(/\r?\n/g) ?? [],
  };
}

/**
 * The text of an editor, which only knows `\n`, with the line endings of the
 * file. Lines that were already there keep theirs, whatever it is; new ones get
 * the most common.
 */
export function keepLineEndings(before: string, text: string): string {
  const old = splitLines(before);
  const { lines } = splitLines(text);
  const windows = old.endings.filter((ending) => ending === "\r\n").length;
  const usual = windows * 2 > old.endings.length ? "\r\n" : "\n";
  if (windows === 0) return lines.join("\n");

  const endings: (string | undefined)[] = [];
  let index = 0;
  for (const change of diffArrays(old.lines, lines)) {
    for (let i = 0; i < change.count; i++) {
      if (change.added) endings.push(undefined);
      else {
        if (!change.removed) endings.push(old.endings[index]);
        index++;
      }
    }
  }
  return lines
    .map((line, i) =>
      i === lines.length - 1 ? line : line + (endings[i] ?? usual),
    )
    .join("");
}

/**
 * Writes what the user typed in a file of the working copy that is already
 * there. `before` is the text the user started from, as `readProjectFile` gave
 * it: if the file is another one now, nothing is written.
 */
export async function writeProjectFile(
  root: string,
  path: string,
  before: string,
  text: string,
): Promise<FileEdit & { before: string }> {
  const file = await resolveInside(root, path);
  if (!(await stat(file)).isFile()) throw new Error("Not a file");
  const current = decodeText(await readFile(file));
  if (current === null || stripBom(current) !== before) {
    throw new FileChangedError(path);
  }
  const mark = current.slice(0, current.length - before.length);
  const after = mark + keepLineEndings(before, text);
  if (after !== current) await writeAtomic(file, Buffer.from(after));
  return { path: await nameIn(root, file), before: current, after };
}
