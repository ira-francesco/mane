import { describe, expect, it } from "vitest";
import {
  describeOrigin,
  firstAddedLines,
  lineEndings,
  linesOf,
  placeBlocks,
  stepOf,
} from "./line-text";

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
    [origin("gone"), "", "gone"],
  ])("%j: %s", (line, text, step) => {
    expect(describeOrigin(line, steps)).toBe(text);
    expect(stepOf(line)).toBe(step);
  });
});

describe("placeBlocks", () => {
  const block = (startLine: number, removed: string[], added: string[]) => ({
    id: String(startLine),
    startLine,
    removed,
    added,
    before: [],
    after: [],
  });
  const blocks = [block(1, ["1"], ["one"]), block(3, [], ["new", "lines"])];

  it("finds every block in the text", () => {
    const lines = linesOf("\uFEFFone\r\n2\r\nnew\r\nlines\r\n3\r\n");
    expect(placeBlocks(blocks, lines)?.map(({ line }) => line)).toEqual([1, 3]);
  });

  it("gives nothing if the text is another one", () => {
    expect(placeBlocks(blocks, linesOf("one\n2\nnew\nother\n3\n"))).toBeNull();
    expect(placeBlocks(blocks, linesOf("one"))).toBeNull();
  });
});

it.each([
  ["a", "LF"],
  ["a\nb\n", "LF"],
  ["a\r\nb\r\n", "CRLF"],
  ["a\r\nb\n", "LF, CRLF"],
])("names the line endings of %j", (content, name) => {
  expect(lineEndings(content)).toBe(name);
});
