import { stat } from "node:fs/promises";
import { resolveInside, UnsafePathError } from "../safe-path.js";

/** What the user switched off: the tools must not give it back. */
export interface Excluded {
  /** Paths relative to the folder. */
  files: readonly string[];
  /** Searches, word for word. */
  queries: readonly string[];
}

export const NOTHING_EXCLUDED: Excluded = { files: [], queries: [] };

/**
 * Which file is at a path on the disk. It does not depend on how the path is
 * written, so another spelling of a name does not get around an exclusion.
 */
export async function fileId(file: string): Promise<string> {
  const { dev, ino } = await stat(file, { bigint: true });
  return `${String(dev)}:${String(ino)}`;
}

const isMissing = (error: unknown): boolean =>
  error instanceof Error &&
  "code" in error &&
  (error.code === "ENOENT" || error.code === "ENOTDIR");

/** The files switched off that are there now. */
export async function excludedIds(
  root: string,
  files: readonly string[],
): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const path of files) {
    try {
      ids.add(await fileId(await resolveInside(root, path)));
    } catch (error) {
      // Nothing that the tools could open: nothing to hide.
      if (!(error instanceof UnsafePathError) && !isMissing(error)) throw error;
    }
  }
  return ids;
}
