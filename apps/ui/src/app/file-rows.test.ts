import { describe, expect, it } from "vitest";
import { countLines, fileRows, foldersOf } from "./file-rows";

const files = ["b.ts", "src/app/x.ts", "src/main.ts", "a.ts"];
const shown = (open: string[]) =>
  fileRows(files, new Set(open)).map(
    (row) => `${"  ".repeat(row.depth)}${row.name}${row.folder ? "/" : ""}`,
  );

describe("fileRows", () => {
  it("shows folders first and closed", () => {
    expect(shown([])).toEqual(["src/", "a.ts", "b.ts"]);
  });

  it("shows the content of the open folders", () => {
    expect(shown(["src", "src/app"])).toEqual([
      "src/",
      "  app/",
      "    x.ts",
      "  main.ts",
      "a.ts",
      "b.ts",
    ]);
  });
});

it("finds the folders to open to see a file", () => {
  expect(foldersOf("src/app/x.ts")).toEqual(["src", "src/app"]);
  expect(foldersOf("a.ts")).toEqual([]);
});

it("counts the lines to decide", () => {
  const block = {
    id: "1",
    startLine: 1,
    removed: ["a"],
    added: ["b", "c"],
    before: [],
    after: [],
  };
  expect(countLines({ blocks: [block, block] })).toEqual({
    added: 4,
    removed: 2,
  });
});
