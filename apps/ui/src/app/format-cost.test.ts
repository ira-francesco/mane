import { expect, it } from "vitest";
import { formatCost } from "./format-cost";

it.each([
  [0, "$0"],
  [0.00001, "< $0.0001"],
  [0.00066, "$0.0007"],
  [0.5, "$0.5000"],
])("writes %d as %s", (usd, text) => {
  expect(formatCost(usd)).toBe(text);
});
