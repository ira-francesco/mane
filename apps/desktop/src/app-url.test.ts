import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEV_SERVER_URL, isAppUrl, resolveAppFile } from "./app-url.js";

const root = resolve("ui-dist");

describe("resolveAppFile", () => {
  it("serves the files of the interface", () => {
    expect(resolveAppFile(root, "app://bundle/")).toBe(
      join(root, "index.html"),
    );
    expect(resolveAppFile(root, "app://bundle/main.js")).toBe(
      join(root, "main.js"),
    );
  });

  it.each([
    "app://bundle/..%2f..%2fsecret",
    "app://bundle/%2e%2e%5c%2e%2e%5csecret",
    "app://other/main.js",
    "file:///main.js",
    "app://bundle/%00",
    "app://bundle/%zz",
  ])("never leaves the folder: %s", (url) => {
    const file = resolveAppFile(root, url);
    expect(file === null || file.startsWith(root)).toBe(true);
  });
});

describe("isAppUrl", () => {
  it("accepts only our own pages", () => {
    expect(isAppUrl("app://bundle/index.html", null)).toBe(true);
    expect(isAppUrl(DEV_SERVER_URL, DEV_SERVER_URL)).toBe(true);
    expect(isAppUrl(DEV_SERVER_URL, null)).toBe(false);
    expect(isAppUrl("app://bundle.example/", null)).toBe(false);
    expect(isAppUrl("https://bundle/", null)).toBe(false);
    expect(isAppUrl("not a url", null)).toBe(false);
  });
});
