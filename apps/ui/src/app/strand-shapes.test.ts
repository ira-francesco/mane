import { expect, it } from "vitest";
import { strandPath, strandWidths } from "./strand-shapes";

it("gives each strand its share of the text", () => {
  const [half, quarter, small, unknown] = strandWidths([500, 250, 1, null]);
  expect((half ?? 0) / (quarter ?? 1)).toBeCloseTo(2);
  // Still there to be seen.
  expect(small).toBe(1.5);
  expect(unknown).toBe(1.5);
});

it("does not invent a share when the tokens are not known", () => {
  expect(strandWidths([null, null])).toEqual([1.5, 1.5]);
});

it("goes from one height to the other", () => {
  expect(strandPath(10, 50, 100)).toBe(
    "M0 10.0C55.0 10.0 45.0 50.0 100.0 50.0",
  );
});
