import { describe, expect, it } from "vitest";
import {
  partText,
  requestText,
  settingsText,
  visibleLines,
} from "./request-text";

const request = {
  model: "m",
  system: [{ type: "text", text: "You edit code." }],
  tools: [{ name: "search" }],
  messages: [
    { role: "user", content: "Hello" },
    {
      role: "assistant",
      content: [
        { type: "text", text: "Let me look." },
        { type: "tool_use", id: "1", name: "search", input: { query: "a" } },
        { type: "something_new", value: 1 },
      ],
    },
    {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "1", content: "a\n b" }],
    },
  ],
};

describe("the text of a request", () => {
  it.each([
    [["system", 0], "You edit code."],
    [["messages", 0], "Hello"],
    [["messages", 2, "content", 0], "a\n b"],
    [null, ""],
  ])("of the part at %j is what was sent", (path, text) => {
    expect(partText(request, path)).toBe(text);
  });

  it("shows the calls of the model, and blocks it does not know", () => {
    const text = partText(request, ["messages", 1]);
    expect(text).toContain('Let me look.\n\nsearch {\n  "query": "a"\n}');
    expect(text).toContain('"something_new"');
  });

  it("leaves nothing out", () => {
    expect(JSON.parse(requestText(request))).toEqual(request);
    expect(JSON.parse(settingsText(request))).toEqual({
      model: "m",
      tools: [{ name: "search" }],
    });
  });

  it("spells out hidden characters but keeps the lines", () => {
    expect(visibleLines("a\r\n\tb\u202E\n")).toBe("a\n\tb⟨U+202E⟩\n");
  });
});
