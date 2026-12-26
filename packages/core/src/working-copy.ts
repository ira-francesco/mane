import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import ignore, { type Ignore } from "ignore";
import {
  isUnsupportedName,
  protectedReason,
  type ProtectedReason,
} from "./exclusions.js";
import { isInside } from "./safe-path.js";

export const MAX_FILE_BYTES = 1024 * 1024;

export type SkipReason =
  | ProtectedReason
  | "gitignore"
  | "symlink"
  | "too-large"
  | "unsupported-name"
  | "not-a-file";

export interface WorkingCopyReport {
  /** Relative paths with `/` separators. */
  copied: string[];
  /** A skipped directory appears once; its content is not listed. */
  skipped: { path: string; reason: SkipReason }[];
}

export class OverlappingFoldersError extends Error {
  override readonly name = "OverlappingFoldersError";

  constructor() {
    super(
      "The working copy and the project folder must not contain each other",
    );
  }
}

/** The rules of one `.gitignore`, which apply below the directory that holds it. */
interface IgnoreScope {
  base: string;
  matcher: Ignore;
}

/** Deeper files override higher ones, as in Git. */
function isGitignored(scopes: readonly IgnoreScope[], path: string): boolean {
  let ignored = false;
  for (const { base, matcher } of scopes) {
    const result = matcher.test(path.slice(base.length));
    if (result.ignored) ignored = true;
    else if (result.unignored) ignored = false;
  }
  return ignored;
}

async function readScope(
  directory: string,
  base: string,
): Promise<IgnoreScope | null> {
  const file = join(directory, ".gitignore");
  const stats = await lstat(file).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return null;
    throw error;
  });
  // A linked .gitignore could point anywhere, so it is not followed.
  if (!stats?.isFile()) return null;
  const rules = (await readFile(file, "utf8")).replace(/^\uFEFF/, "");
  return { base, matcher: ignore().add(rules) };
}

/** Real path of a directory that may not exist yet. */
async function realTarget(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    const parent = dirname(path);
    if (parent === path) throw error;
    return join(await realTarget(parent), basename(path));
  }
}

/**
 * Copies the files the agent may work on from `source` into `destination`,
 * which must be empty or missing. `source` is only read.
 */
export async function createWorkingCopy(
  source: string,
  destination: string,
): Promise<WorkingCopyReport> {
  const from = await realpath(source);
  const to = await realTarget(resolve(destination));
  if (isInside(from, to) || isInside(to, from)) {
    throw new OverlappingFoldersError();
  }
  await mkdir(to, { recursive: true });
  if ((await readdir(to)).length > 0) {
    throw new Error("The working copy folder is not empty");
  }

  const report: WorkingCopyReport = { copied: [], skipped: [] };

  async function copyDirectory(
    prefix: string,
    inherited: readonly IgnoreScope[],
  ) {
    const directory = join(from, prefix);
    const own = await readScope(directory, prefix);
    const scopes = own ? [...inherited, own] : inherited;

    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : 1));

    for (const entry of entries) {
      const path = prefix + entry.name;
      const skip = (reason: SkipReason) =>
        report.skipped.push({ path, reason });
      const reason = protectedReason(entry.name);

      if (reason !== null) skip(reason);
      else if (isUnsupportedName(entry.name)) skip("unsupported-name");
      else if (entry.isSymbolicLink()) skip("symlink");
      else if (isGitignored(scopes, entry.isDirectory() ? `${path}/` : path))
        skip("gitignore");
      else if (entry.isDirectory()) {
        await mkdir(join(to, path));
        await copyDirectory(`${path}/`, scopes);
      } else if (entry.isFile()) {
        const stats = await lstat(join(from, path));
        if (stats.size > MAX_FILE_BYTES) {
          skip("too-large");
          continue;
        }
        await copyFile(join(from, path), join(to, path));
        // A read-only original must still be editable in the copy.
        await chmod(join(to, path), stats.mode | 0o200);
        report.copied.push(path);
      } else skip("not-a-file");
    }
  }

  await copyDirectory("", []);
  return report;
}
