import type { ChangeBlock, LineOrigin, StepSummary } from "@mane/shared";
import { STRINGS } from "./strings";

/**
 * For each block, the line of the working copy where its added lines start,
 * from 1. A block knows only its line in the agreed version.
 */
export function firstAddedLines(
  blocks: readonly Pick<ChangeBlock, "startLine" | "removed" | "added">[],
): number[] {
  let shift = 0;
  return blocks.map(({ startLine, removed, added }) => {
    const first = startLine + shift;
    shift += added.length - removed.length;
    return first;
  });
}

/** The step to open for a line: who wrote it, or else who moved it. */
export function stepOf(origin: LineOrigin): string | null {
  return origin.stepId ?? origin.movedAtStep;
}

/**
 * Says where a line comes from. Steps are named by their place in the list.
 * Empty if one is not there: the branch has changed and the file has not yet.
 */
export function describeOrigin(
  origin: LineOrigin,
  steps: readonly Pick<StepSummary, "id">[],
): string {
  const nameOf = (id: string) =>
    `${STRINGS.origin.step} ${String(steps.findIndex((step) => step.id === id) + 1)}`;
  const { stepId, movedAtStep, editedByUser } = origin;
  const isHere = (id: string | null) =>
    id === null || steps.some((step) => step.id === id);
  if (!isHere(stepId) || !isHere(movedAtStep)) return "";
  const parts: string[] = [];
  if (stepId !== null) {
    parts.push(`${STRINGS.origin.written} ${nameOf(stepId)}`);
  } else if (!editedByUser) {
    parts.push(STRINGS.origin.untouched);
  }
  if (movedAtStep !== null) {
    parts.push(`${STRINGS.origin.moved} ${nameOf(movedAtStep)}`);
  }
  if (editedByUser) {
    parts.push(
      stepId === null ? STRINGS.origin.byUser : STRINGS.origin.thenByUser,
    );
  }
  return parts.join(", ");
}

/** Where a block is in the working copy. */
export interface PlacedBlock {
  block: ChangeBlock;
  /** The line of its first added line, or where the removed ones were. */
  line: number;
}

/**
 * Finds the blocks in the text of the working copy. `null` if they do not
 * describe that text: the two are read one after the other, and a file may
 * change in between. A decision must never sit beside other lines.
 */
export function placeBlocks(
  blocks: readonly ChangeBlock[],
  lines: readonly string[],
): PlacedBlock[] | null {
  const first = firstAddedLines(blocks);
  const placed = blocks.map((block, index) => ({
    block,
    line: first[index] ?? 1,
  }));
  const isThere = placed.every(({ block, line }) =>
    block.added.every((text, index) => lines[line - 1 + index] === text),
  );
  return isThere ? placed : null;
}

/** The lines of a file, as the blocks count them. */
export function linesOf(content: string): string[] {
  return content.replace(/^\uFEFF/, "").split(/\r?\n/);
}

/** The line endings of a file, as shown in the status bar. */
export function lineEndings(content: string): "LF" | "CRLF" | "LF, CRLF" {
  const all = content.match(/\r?\n/g) ?? [];
  const windows = all.filter((ending) => ending === "\r\n").length;
  if (windows === 0) return "LF";
  return windows === all.length ? "CRLF" : "LF, CRLF";
}

/** The lines written or changed by the user, from 1. */
export function ownLines(origins: readonly LineOrigin[]): Set<number> {
  return new Set(
    origins.flatMap((origin, index) =>
      origin.editedByUser ? [index + 1] : [],
    ),
  );
}

/** Groups `count` lines from `first` on: those of the user, and the others. */
export function splitByAuthor(
  first: number,
  count: number,
  own: ReadonlySet<number>,
): { first: number; last: number; own: boolean }[] {
  const runs: { first: number; last: number; own: boolean }[] = [];
  for (let line = first; line < first + count; line++) {
    const run = runs.at(-1);
    if (run?.own === own.has(line)) run.last = line;
    else runs.push({ first: line, last: line, own: own.has(line) });
  }
  return runs;
}
