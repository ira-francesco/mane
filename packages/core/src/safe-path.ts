import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, sep, win32 } from "node:path";
import { isUnsupportedName, protectedReason } from "./exclusions.js";

/** The requested path is not one the agent may read or write. */
export class UnsafePathError extends Error {
  override readonly name = "UnsafePathError";

  constructor(requested: string, reason: string) {
    super(`Path not allowed: ${JSON.stringify(requested)} (${reason})`);
  }
}

/** True if `target` is `root` or lives under it. Both must be real paths. */
export function isInside(root: string, target: string): boolean {
  const path = relative(root, target);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/**
 * Turns a relative path coming from the model into an absolute path inside
 * `root`. The file does not need to exist. Every existing part is resolved to
 * its real path, so symbolic links, junctions, Windows short names and letter
 * case cannot lead outside `root` or onto a protected file.
 */
export async function resolveInside(
  root: string,
  requested: string,
): Promise<string> {
  const reject = (reason: string) => new UnsafePathError(requested, reason);
  const assertAllowed = (name: string) => {
    const reason = protectedReason(name);
    if (reason !== null) throw reject(`protected: ${reason}`);
  };

  // `win32.isAbsolute` also covers POSIX absolute paths and network shares.
  if (win32.isAbsolute(requested) || /^[a-z]:/i.test(requested)) {
    throw reject("absolute path");
  }
  const segments = requested
    .split(/[/\\]/)
    .filter((part) => part !== "" && part !== ".");
  if (segments.length === 0) throw reject("empty path");
  for (const segment of segments) {
    if (segment === "..") throw reject("parent directory");
    if (isUnsupportedName(segment)) throw reject("unsupported name");
    assertAllowed(segment);
  }

  const realRoot = await realpath(root);
  let current = realRoot;
  for (const [index, segment] of segments.entries()) {
    const next = join(current, segment);
    let stats;
    try {
      stats = await lstat(next);
    } catch (error) {
      // Nothing from here on exists yet, so there is nothing left to resolve.
      if (isMissing(error)) return join(current, ...segments.slice(index));
      throw error;
    }

    try {
      current = await realpath(next);
    } catch (error) {
      // A dangling link looks like a new file but writing to it follows the link.
      if (stats.isSymbolicLink()) throw reject("broken link");
      throw error;
    }
    if (!isInside(realRoot, current)) throw reject("outside the folder");
    relative(realRoot, current).split(sep).forEach(assertAllowed);

    if (index < segments.length - 1 && !(await lstat(current)).isDirectory()) {
      throw reject("not a directory");
    }
  }
  if (current === realRoot) throw reject("the folder itself");
  return current;
}
