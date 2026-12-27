import { expect, it } from "vitest";
import { fileIcon, fileShape } from "./file-icons";

it.each([
  ["main.ts", "typescript"],
  ["orders.service.spec.ts", "typescript"],
  ["App.TSX", "react"],
  ["tsconfig.json", "json"],
  // The whole name comes before the extension.
  ["package.json", "npm"],
  ["LICENSE.md", "license"],
  ["Dockerfile", "docker"],
  [".gitignore", "git"],
])("knows %s", (name, icon) => {
  expect(fileIcon(name)).toBe(icon);
  expect(fileShape(name)).toMatch(/^M/);
});

it.each(["notes", "data.bin", "ts", "file.", ".unknown", "a.constructor"])(
  "leaves the plain sheet to %s",
  (name) => {
    expect(fileIcon(name)).toBeNull();
    expect(fileShape(name)).toBeNull();
  },
);
