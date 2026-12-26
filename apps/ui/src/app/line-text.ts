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

/** Says where a line comes from. Steps are named by their place in the list. */
export function describeOrigin(
  origin: LineOrigin,
  steps: readonly Pick<StepSummary, "id">[],
): string {
  const nameOf = (id: string) =>
    `${STRINGS.origin.step} ${String(steps.findIndex((step) => step.id === id) + 1)}`;
  const { stepId, movedAtStep, editedByUser } = origin;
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
