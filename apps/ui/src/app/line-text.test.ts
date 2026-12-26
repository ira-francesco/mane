import { describe, expect, it } from "vitest";
import { describeOrigin, firstAddedLines, stepOf } from "./line-text";

describe("firstAddedLines", () => {
  it("counts what the earlier blocks added and removed", () => {
    // 1 2 3 4 5 6 -> 1 a b 3 5 c
    const blocks = [
      { startLine: 2, removed: ["2"], added: ["a", "b"] },
      { startLine: 4, removed: ["4"], added: [] },
      { startLine: 6, removed: ["6"], added: ["c"] },
    ];
    expect(firstAddedLines(blocks)).toEqual([2, 5, 6]);
  });
});

describe("describeOrigin", () => {
  const steps = [{ id: "a" }, { id: "b" }];
  const origin = (
    stepId: string | null,
    movedAtStep: string | null = null,
    editedByUser = false,
  ) => ({ stepId, movedAtStep, editedByUser });

  it.each([
    [origin("a"), "written at step 1", "a"],
    [origin("a", "b"), "written at step 1, moved at step 2", "a"],
    [origin("b", null, true), "written at step 2, then changed by you", "b"],
    [origin(null), "never changed by the agent", null],
    [origin(null, "b"), "never changed by the agent, moved at step 2", "b"],
    [origin(null, null, true), "written by you", null],
  ])("%j: %s", (line, text, step) => {
    expect(describeOrigin(line, steps)).toBe(text);
    expect(stepOf(line)).toBe(step);
  });
});
