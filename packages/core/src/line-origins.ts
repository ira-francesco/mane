// Which step wrote each line of a file. Nothing is saved for this: the changes
// in the step log hold the whole text before and after, and are gone through
// again.
import type { LineOrigin } from "@mane/shared";
import { diffArrays } from "diff";
import type { FileRevision, StepLog } from "./step-log.js";

/** The file at one moment. There is one origin for each line. */
interface Version {
  lines: string[];
  origins: LineOrigin[];
}

const UNTOUCHED: LineOrigin = {
  stepId: null,
  movedAtStep: null,
  editedByUser: false,
};

/** Letters and digits a moved group must have, as in `git blame -M`. */
const MOVED_MIN_CHARACTERS = 20;
/** How much text two lines must share to be the same line, corrected. */
const SIMILAR = 0.5;
/** Pairs of lines compared in one block. Beyond, no line is matched. */
const MAX_COMPARISONS = 10_000;

/**
 * The lines as the editor counts them, without their endings: adding a line
 * after a last one with no ending must not count as a change to it.
 */
function linesOf(text: string | null): string[] {
  const lines = (text ?? "").replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Lines taken out and the ones in their place, by index. */
interface Block {
  removed: number[];
  added: number[];
}

/** For each new line the old one it is the same as, and what differs. */
function compare(before: string[], after: string[]) {
  const same: (number | null)[] = [];
  const blocks: Block[] = [];
  let old = 0;
  let block: Block | null = null;
  for (const change of diffArrays(before, after)) {
    if (!change.added && !change.removed) {
      block = null;
      for (let i = 0; i < change.count; i++) same.push(old++);
      continue;
    }
    if (!block) {
      block = { removed: [], added: [] };
      blocks.push(block);
    }
    for (let i = 0; i < change.count; i++) {
      if (change.removed) block.removed.push(old++);
      else block.added.push(same.push(null) - 1);
    }
  }
  return { same, blocks };
}

/**
 * Groups of lines cut from one place and pasted in another: new line to old
 * line. Only if there is a single way to match them, and enough text to tell
 * them from a line like `}` that is everywhere.
 */
function movedLines(
  before: string[],
  after: string[],
  blocks: Block[],
): Map<number, number> {
  const removed = new Set(blocks.flatMap((block) => block.removed));
  const added = new Set(blocks.flatMap((block) => block.added));
  const places = (lines: string[], among: Set<number>) => {
    const found = new Map<string, number[]>();
    for (const index of among) {
      const line = lines[index] ?? "";
      const list = found.get(line);
      if (list) list.push(index);
      else found.set(line, [index]);
    }
    return found;
  };
  const oldPlaces = places(before, removed);
  const newPlaces = places(after, added);
  /** How many lines are the same from here on, up to `max`. */
  const runLength = (
    a: [string[], Set<number>, number],
    b: [string[], Set<number>, number],
    max = Infinity,
  ) => {
    const [linesA, amongA, startA] = a;
    const [linesB, amongB, startB] = b;
    let count = 0;
    while (
      count < max &&
      amongA.has(startA + count) &&
      amongB.has(startB + count) &&
      linesA[startA + count] === linesB[startB + count]
    ) {
      count++;
    }
    return count;
  };

  const moved = new Map<number, number>();
  for (const start of added) {
    if (moved.has(start)) continue;
    const candidates = oldPlaces.get(after[start] ?? "") ?? [];
    let length = 0;
    let from: number | null = null;
    for (const candidate of candidates) {
      const count = runLength(
        [after, added, start],
        [before, removed, candidate],
      );
      // As long as another one: no way to tell which.
      if (count === length) from = null;
      if (count > length) [length, from] = [count, candidate];
    }
    if (from === null) continue;
    const text = after.slice(start, start + length).join("");
    if ((text.match(/[\p{L}\p{N}]/gu) ?? []).length < MOVED_MIN_CHARACTERS) {
      continue;
    }
    const pastedTwice = (newPlaces.get(after[start] ?? "") ?? []).some(
      (other) =>
        other !== start &&
        runLength([after, added, start], [after, added, other], length) ===
          length,
    );
    if (pastedTwice) continue;
    for (let i = 0; i < length; i++) moved.set(start + i, from + i);
  }
  return moved;
}

/** From 0 to 1: how much of the text of two lines is the same, by words. */
function similarity(a: string, b: string): number {
  const words = (line: string) =>
    line.toLowerCase().match(/[\p{L}\p{N}_$]+|\S/gu) ?? [];
  const size = (list: string[]) => list.join("").length;
  const [left, right] = [words(a), words(b)];
  const shared = diffArrays(left, right)
    .filter((change) => !change.added && !change.removed)
    .reduce((sum, change) => sum + size(change.value), 0);
  const total = size(left) + size(right);
  return total === 0 ? 0 : (2 * shared) / total;
}

/**
 * Which removed line each added one corrects: new line to old line. One by one
 * if they are as many; otherwise the most similar, in the same order.
 */
function correctedLines(
  before: string[],
  after: string[],
  { removed, added }: Block,
): Map<number, number> {
  if (removed.length === added.length) {
    return new Map(added.map((line, index) => [line, removed[index] ?? 0]));
  }
  const pairs = new Map<number, number>();
  if (removed.length * added.length > MAX_COMPARISONS) return pairs;

  const scores = added.map((line) =>
    removed.map((old) => {
      const score = similarity(before[old] ?? "", after[line] ?? "");
      return score >= SIMILAR ? score : 0;
    }),
  );
  // best[i][j]: the highest total from the added line i and the removed j on.
  const best = Array.from({ length: added.length + 1 }, () =>
    new Array<number>(removed.length + 1).fill(0),
  );
  const at = (i: number, j: number) => best[i]?.[j] ?? 0;
  const score = (i: number, j: number) => scores[i]?.[j] ?? 0;
  for (let i = added.length - 1; i >= 0; i--) {
    for (let j = removed.length - 1; j >= 0; j--) {
      const paired = score(i, j) > 0 ? score(i, j) + at(i + 1, j + 1) : 0;
      const row = best[i];
      if (row) row[j] = Math.max(paired, at(i + 1, j), at(i, j + 1));
    }
  }
  let i = 0;
  let j = 0;
  while (i < added.length && j < removed.length) {
    if (score(i, j) > 0 && at(i, j) === score(i, j) + at(i + 1, j + 1)) {
      pairs.set(added[i++] ?? 0, removed[j++] ?? 0);
    } else if (at(i, j) === at(i + 1, j)) i++;
    else j++;
  }
  return pairs;
}

function originAt(version: Version, line: number): LineOrigin {
  const origin = version.origins[line];
  if (!origin) throw new Error(`No origin for line ${String(line + 1)}`);
  return origin;
}

/**
 * Lines that are new or different were written by the step. The ones it only
 * moved keep who wrote them.
 */
function editedByStep(
  version: Version,
  lines: string[],
  stepId: string,
): Version {
  const { same, blocks } = compare(version.lines, lines);
  const moved = movedLines(version.lines, lines, blocks);
  const origins = same.map((old, line) => {
    if (old !== null) return originAt(version, old);
    const from = moved.get(line);
    return from === undefined
      ? { stepId, movedAtStep: null, editedByUser: false }
      : { ...originAt(version, from), movedAtStep: stepId };
  });
  return { lines, origins };
}

/** The lines the user changed keep the step that wrote them, if it is known. */
function correctedByUser(last: Version, lines: string[], blocks: Block[]) {
  const corrected = new Map(
    blocks.flatMap((block) => [...correctedLines(last.lines, lines, block)]),
  );
  return (line: number, moved?: number): LineOrigin => {
    const old = moved ?? corrected.get(line);
    return {
      ...(old === undefined ? UNTOUCHED : originAt(last, old)),
      editedByUser: true,
    };
  };
}

/**
 * The user wrote in the editor. A new line is theirs, also if a step once wrote
 * the same.
 */
function writtenByUser(last: Version, lines: string[]): Version {
  const { same, blocks } = compare(last.lines, lines);
  const moved = movedLines(last.lines, lines, blocks);
  const corrected = correctedByUser(last, lines, blocks);
  return {
    lines,
    origins: same.map((old, line) =>
      old === null ? corrected(line, moved.get(line)) : originAt(last, old),
    ),
  };
}

/**
 * The text changed with no step: the user rejected a block or took the file
 * from the disk. A line that comes back gets the origin it had, because the
 * step that was undone did not write it.
 */
function changedElsewhere(earlier: Version[], lines: string[]): Version {
  const last = earlier.at(-1);
  if (!last) return { lines, origins: lines.map(() => UNTOUCHED) };

  const { same, blocks } = compare(last.lines, lines);
  const origins = same.map((old) =>
    old === null ? null : originAt(last, old),
  );
  // The newest version first.
  for (const version of earlier.slice(0, -1).reverse()) {
    if (!origins.includes(null)) break;
    compare(version.lines, lines).same.forEach((old, line) => {
      if (old !== null) origins[line] ??= originAt(version, old);
    });
  }
  const corrected = correctedByUser(last, lines, blocks);
  return {
    lines,
    origins: origins.map((origin, line) => origin ?? corrected(line)),
  };
}

/**
 * Goes through the changes of one file, oldest first, up to its current text.
 * `null` is a file that is not there.
 */
export function replayOrigins(
  revisions: readonly FileRevision[],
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
    const version = changedElsewhere(versions, lines);
    versions.push(version);
    return version;
  };
  revisions.forEach(({ stepId, before, after }, index) => {
    if (stepId === null) {
      versions.push(writtenByUser(moveTo(before), linesOf(after)));
      return;
    }
    // A step counts as a whole: it may paste some lines first and cut them later.
    if (revisions[index - 1]?.stepId !== stepId) moveTo(before);
    if (revisions[index + 1]?.stepId === stepId) return;
    const found = versions.at(-1);
    if (!found) throw new Error("An edit without the text before it");
    versions.push(editedByStep(found, linesOf(after), stepId));
  });
  return moveTo(current).origins;
}

/**
 * The origin of every line of a file of the working copy, following the branch
 * that ends with `stepId`.
 */
export function lineOrigins(
  log: StepLog,
  sessionId: string,
  stepId: string | null,
  path: string,
  current: string,
): LineOrigin[] {
  return replayOrigins(log.listFileRevisions(sessionId, stepId, path), current);
}
