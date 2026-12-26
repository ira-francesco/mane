// Which step wrote each line of a file. Nothing is saved for this: the edits in
// the step log hold the whole text before and after, and are gone through again.
import type { Edit } from "@mane/shared";
import { diffArrays } from "diff";
import type { StepLog } from "./step-log.js";

export interface LineOrigin {
  /** The step that wrote the line, or `null` if the agent never did. */
  stepId: string | null;
  /** True if the user changed the line after that step, or added it. */
  editedByUser: boolean;
}

/** The file at one moment. There is one origin for each line. */
interface Version {
  lines: string[];
  origins: LineOrigin[];
}

const UNTOUCHED: LineOrigin = { stepId: null, editedByUser: false };

/**
 * The lines as the editor counts them, without their endings: adding a line
 * after a last one with no ending must not count as a change to it.
 */
function linesOf(text: string | null): string[] {
  const lines = (text ?? "").replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

interface Match {
  /** The old line it is the same as. */
  same?: number;
  /** The old line it takes the place of. */
  replaces?: number;
}

/** For each new line, the old one it comes from. */
function matchLines(before: string[], after: string[]): Match[] {
  const matches: Match[] = [];
  let old = 0;
  /** Old lines taken out, whose place was not taken yet. */
  let removed: number[] = [];
  for (const change of diffArrays(before, after)) {
    if (change.removed) {
      for (let i = 0; i < change.count; i++) removed.push(old++);
    } else if (change.added) {
      for (let i = 0; i < change.count; i++) {
        const replaces = removed.shift();
        matches.push(replaces === undefined ? {} : { replaces });
      }
    } else {
      removed = [];
      for (let i = 0; i < change.count; i++) matches.push({ same: old++ });
    }
  }
  return matches;
}

function originAt(version: Version, line: number): LineOrigin {
  const origin = version.origins[line];
  if (!origin) throw new Error(`No origin for line ${String(line + 1)}`);
  return origin;
}

/** Lines that are new or different were written by the step. */
function editedByStep(
  version: Version,
  lines: string[],
  stepId: string,
): Version {
  const origins = matchLines(version.lines, lines).map(({ same }) =>
    same === undefined
      ? { stepId, editedByUser: false }
      : originAt(version, same),
  );
  return { lines, origins };
}

/**
 * The text changed with no step: the user rejected a block or took the file
 * from the disk. A line that comes back gets the origin it had, because the
 * step that was undone did not write it.
 */
function editedByUser(earlier: Version[], lines: string[]): Version {
  const last = earlier.at(-1);
  if (!last) return { lines, origins: lines.map(() => UNTOUCHED) };

  const matches = matchLines(last.lines, lines);
  const origins = matches.map(({ same }) =>
    same === undefined ? null : originAt(last, same),
  );
  // The newest version first.
  for (const version of earlier.slice(0, -1).reverse()) {
    if (!origins.includes(null)) break;
    matchLines(version.lines, lines).forEach(({ same }, line) => {
      if (same !== undefined) origins[line] ??= originAt(version, same);
    });
  }
  return {
    lines,
    origins: origins.map((origin, line) => {
      if (origin) return origin;
      const replaces = matches[line]?.replaces;
      const stepId =
        replaces === undefined ? null : originAt(last, replaces).stepId;
      return { stepId, editedByUser: true };
    }),
  };
}

/**
 * Goes through the edits of one file, oldest first, up to its current text.
 * `null` is a file that is not there.
 */
export function replayOrigins(
  edits: readonly Pick<Edit, "stepId" | "before" | "after">[],
  current: string | null,
): LineOrigin[] {
  const versions: Version[] = [];
  const moveTo = (text: string | null): Version => {
    const lines = linesOf(text);
    const last = versions.at(-1);
    if (
      last?.lines.length === lines.length &&
      last.lines.every((line, index) => line === lines[index])
    ) {
      return last;
    }
    const version = editedByUser(versions, lines);
    versions.push(version);
    return version;
  };
  for (const edit of edits) {
    const found = moveTo(edit.before);
    versions.push(editedByStep(found, linesOf(edit.after), edit.stepId));
  }
  return moveTo(current).origins;
}

/**
 * The origin of every line of a file of the working copy, following the branch
 * that ends with `stepId`.
 */
export function lineOrigins(
  log: StepLog,
  stepId: string | null,
  path: string,
  current: string,
): LineOrigin[] {
  const edits = stepId === null ? [] : log.listFileEdits(stepId, path);
  return replayOrigins(edits, current);
}
