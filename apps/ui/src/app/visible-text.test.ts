import { describe, expect, it } from "vitest";
import { hasHiddenText, hiddenRanges, visibleText } from "./visible-text";

describe("visibleText", () => {
  it.each([
    ["a right-to-left override", "\u202E", "⟨U+202E⟩"],
    ["a direction isolate", "\u2066", "⟨U+2066⟩"],
    ["a zero-width space", "\u200B", "⟨U+200B⟩"],
    ["a line separator", "\u2028", "⟨U+2028⟩"],
    ["a lone carriage return", "\r", "⟨U+000D⟩"],
    ["an invisible letter", "\u3164", "⟨U+3164⟩"],
    ["a tag character", "\u{E0041}", "⟨U+E0041⟩"],
  ])("spells out %s", (_name, character, shown) => {
    expect(visibleText(`if (a${character}) {`)).toBe(`if (a${shown}) {`);
  });

  it("leaves normal code as it is", () => {
    const line = "\tconst città = 'perché ❤\uFE0F'; // 日本語";
    expect(visibleText(line)).toBe(line);
    expect(hasHiddenText([line])).toBe(false);
  });

  it("tells whether a block has hidden characters", () => {
    expect(hasHiddenText(["fine", "not\u200Bfine"])).toBe(true);
  });
});

describe("hiddenRanges", () => {
  it("finds them, but not the ends of the lines", () => {
    expect(hiddenRanges("a\n\u200Bb\t\n\u{E0041}")).toEqual([
      { start: 2, end: 3 },
      { start: 6, end: 8 },
    ]);
  });
});
