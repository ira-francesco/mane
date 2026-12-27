// The changes of the agent waiting for the user, block by block.
//
// For each file there is an agreed version (`base`), at first the one copied
// when the folder was opened. What differs between it and the working copy is
// still to be decided. Accepting a block moves it into `base` and into the
// user's file; rejecting it takes it out of the copy.
import { createHash, randomUUID } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { diffLines } from "diff";
import { listFiles } from "./project-files.js";
import { resolveInside } from "./safe-path.js";
import { decodeText } from "./tools/tool.js";
import { leftOutReason } from "./working-copy.js";

/** Lines kept around a block, to show where it is. */
const CONTEXT_LINES = 2;

export interface ReviewFolders {
  /** The agreed versions. */
  base: string;
  /** The working copy of the agent. */
  copy: string;
  /** The folder of the user. */
  original: string;
}

export interface ChangeBlock {
  /** Depends on the content: an old id is not accepted after a change. */
  id: string;
  /** Line of the agreed version where the block starts, from 1. */
  startLine: number;
  removed: string[];
  added: string[];
  before: string[];
  after: string[];
}

export interface FileChange {
  path: string;
  isNew: boolean;
  /** The user's file is no longer the agreed one: nothing can be written. */
  conflict: boolean;
  /**
   * The conflict is with a file of the user that the agent is not given
   * (ignored by Git, too large): its content must never reach the copy.
   */
  leftOut: boolean;
  blocks: ChangeBlock[];
}

export type Decision = "accept" | "reject";

/** The user's file changed outside the app. */
export class ConflictError extends Error {
  override readonly name = "ConflictError";

  constructor(path: string) {
    super(`The file changed outside the app: ${path}`);
  }
}

export class BlockNotFoundError extends Error {
  override readonly name = "BlockNotFoundError";

  constructor(path: string) {
    super(`This change is no longer there: ${path}`);
  }
}

/** Unchanged text, or a block: what was there and what replaces it. */
type Part = { same: string } | { id: string; oldText: string; newText: string };

/** Splits two versions into parts. Line endings stay inside the parts. */
function partsOf(before: string | null, after: string): Part[] {
  const parts: Part[] = [];
  let oldText = "";
  let newText = "";
  let line = 1;
  let start = 1;
  const push = () => {
    if (oldText === "" && newText === "") return;
    const id = createHash("sha256")
      .update(JSON.stringify([start, oldText, newText]))
      .digest("hex")
      .slice(0, 16);
    parts.push({ id, oldText, newText });
    oldText = "";
    newText = "";
  };
  for (const change of diffLines(before ?? "", after)) {
    if (!change.added && !change.removed) {
      push();
      parts.push({ same: change.value });
      line += change.count;
      continue;
    }
    if (oldText === "" && newText === "") start = line;
    if (change.removed) {
      oldText += change.value;
      line += change.count;
    } else newText += change.value;
  }
  push();
  // A new empty file has no lines, but it still has to be decided.
  if (before === null && parts.length === 0) {
    parts.push({ id: "new-empty-file", oldText: "", newText: "" });
  }
  return parts;
}

/** The lines of a piece of text, without their endings. */
function linesOf(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

export function changeBlocks(
  before: string | null,
  after: string,
): ChangeBlock[] {
  const parts = partsOf(before, after);
  const blocks: ChangeBlock[] = [];
  let line = 1;
  for (const [index, part] of parts.entries()) {
    if ("same" in part) {
      line += linesOf(part.same).length;
      continue;
    }
    const previous = parts[index - 1];
    const next = parts[index + 1];
    const removed = linesOf(part.oldText);
    blocks.push({
      id: part.id,
      startLine: line,
      removed,
      added: linesOf(part.newText),
      before:
        previous && "same" in previous
          ? linesOf(previous.same).slice(-CONTEXT_LINES)
          : [],
      after:
        next && "same" in next
          ? linesOf(next.same).slice(0, CONTEXT_LINES)
          : [],
    });
    line += removed.length;
  }
  return blocks;
}

/** The two versions after a decision on one block. */
export function decide(
  before: string | null,
  after: string,
  blockId: string,
  decision: Decision,
): { before: string; after: string } | null {
  const parts = partsOf(before, after);
  if (!parts.some((part) => "id" in part && part.id === blockId)) return null;
  const build = (side: "before" | "after") =>
    parts
      .map((part) => {
        if ("same" in part) return part.same;
        const decided = part.id === blockId;
        if (side === "before") {
          return decided && decision === "accept" ? part.newText : part.oldText;
        }
        return decided && decision === "reject" ? part.oldText : part.newText;
      })
      .join("");
  return { before: build("before"), after: build("after") };
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

async function readBytes(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

const sameBytes = (a: Buffer | null, b: Buffer | null) =>
  a === null || b === null ? a === b : a.equals(b);

/**
 * The path of a file of the user that may be written. Throws if it is protected
 * or if a link leads it somewhere else.
 */
async function originalPath(root: string, path: string): Promise<string> {
  const file = await resolveInside(root, path);
  const expected = join(await realpath(root), ...path.split("/"));
  const stats = await lstat(expected).catch((error: unknown) => {
    if (isMissing(error)) return null;
    throw error;
  });
  if (stats?.isSymbolicLink() || file !== expected) {
    throw new ConflictError(path);
  }
  return file;
}

/** Writes a temporary file beside the target, then renames it over it. */
async function writeAtomic(file: string, content: Buffer): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const mode = await lstat(file).then(
    (stats) => stats.mode,
    (error: unknown) => {
      if (isMissing(error)) return null;
      throw error;
    },
  );
  const temporary = join(dirname(file), `.mane-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { flag: "wx" });
    if (mode !== null) await chmod(temporary, mode);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Every file with something left to decide, in the order of the tree. */
export async function listChanges(
  folders: ReviewFolders,
): Promise<FileChange[]> {
  const changes: FileChange[] = [];
  for (const path of await listFiles(folders.copy)) {
    const base = await readBytes(join(folders.base, path));
    const copy = await readFile(join(folders.copy, path));
    if (base?.equals(copy)) continue;
    const before = base === null ? null : decodeText(base);
    const after = decodeText(copy);
    // The agent writes only text: a binary difference is not one of its edits.
    if (after === null || (base !== null && before === null)) continue;
    const current = await readBytes(join(folders.original, path));
    const conflict = !sameBytes(current, base);
    changes.push({
      path,
      isNew: base === null,
      conflict,
      leftOut:
        conflict && (await leftOutReason(folders.original, path)) !== null,
      blocks: changeBlocks(before, after),
    });
  }
  return changes;
}

async function textsOf(folders: ReviewFolders, path: string) {
  // Also refuses a path that leads outside the folders of the app.
  const copyFile = await resolveInside(folders.copy, path);
  const baseFile = await resolveInside(folders.base, path);
  const base = await readBytes(baseFile);
  const copy = await readBytes(copyFile);
  const before = base === null ? null : decodeText(base);
  const after = copy === null ? null : decodeText(copy);
  if (after === null || (base !== null && before === null)) {
    throw new BlockNotFoundError(path);
  }
  return { copyFile, baseFile, base, before, after };
}

/**
 * Writes the block into the user's file, only if that file is still the agreed
 * one.
 */
export async function acceptBlock(
  folders: ReviewFolders,
  path: string,
  blockId: string,
): Promise<void> {
  const { baseFile, base, before, after } = await textsOf(folders, path);
  const result = decide(before, after, blockId, "accept");
  if (!result) throw new BlockNotFoundError(path);
  const target = await originalPath(folders.original, path);
  if (!sameBytes(await readBytes(target), base)) throw new ConflictError(path);
  const content = Buffer.from(result.before);
  await writeAtomic(target, content);
  await writeAtomic(baseFile, content);
}

/**
 * Accepts every change of a file with one write. `blockIds` are the blocks the
 * user was shown: if they are not exactly those there now, nothing is written.
 */
export async function acceptFile(
  folders: ReviewFolders,
  path: string,
  blockIds: readonly string[],
): Promise<void> {
  const { baseFile, copyFile, base, before, after } = await textsOf(
    folders,
    path,
  );
  const current = changeBlocks(before, after).map((block) => block.id);
  if (
    current.length === 0 ||
    current.length !== blockIds.length ||
    current.some((id, index) => id !== blockIds[index])
  ) {
    throw new BlockNotFoundError(path);
  }
  const target = await originalPath(folders.original, path);
  if (!sameBytes(await readBytes(target), base)) throw new ConflictError(path);
  const content = await readFile(copyFile);
  if (decodeText(content) !== after) throw new BlockNotFoundError(path);
  await writeAtomic(target, content);
  await writeAtomic(baseFile, content);
}

/** Takes the block out of the working copy. Returns the lines taken out. */
export async function rejectBlock(
  folders: ReviewFolders,
  path: string,
  blockId: string,
): Promise<string[]> {
  const { copyFile, base, before, after } = await textsOf(folders, path);
  const block = changeBlocks(before, after).find((one) => one.id === blockId);
  const result = decide(before, after, blockId, "reject");
  if (!block || !result) throw new BlockNotFoundError(path);
  // A new file with nothing left is not created at all.
  if (base === null && result.after === "") await rm(copyFile);
  else await writeAtomic(copyFile, Buffer.from(result.after));
  return block.added;
}

/**
 * Drops the changes of the agent to a file and takes the one of the user. A
 * file the working copy leaves out is not taken: the copy just loses the path,
 * and `left-out` is returned.
 */
export async function useOriginal(
  folders: ReviewFolders,
  path: string,
): Promise<"taken" | "left-out"> {
  const copyFile = await resolveInside(folders.copy, path);
  const baseFile = await resolveInside(folders.base, path);
  const target = await originalPath(folders.original, path);
  // Judged by the user's folder: the agent can edit the rules in the copy.
  const leftOut = (await leftOutReason(folders.original, path)) !== null;
  const current = leftOut ? null : await readBytes(target);
  if (current === null) {
    await rm(copyFile, { force: true });
    await rm(baseFile, { force: true });
    return leftOut ? "left-out" : "taken";
  }
  await writeAtomic(copyFile, current);
  await writeAtomic(baseFile, current);
  return "taken";
}
