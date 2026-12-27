import type { FileContentResult } from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftSaver } from "./draft-saver";

const text = (content: string): FileContentResult => ({
  kind: "text",
  content,
  origins: [],
});

let writes: string[];
let settled: string[];
let failed: string[];
let write: (before: string, typed: string) => Promise<FileContentResult>;
let saver: DraftSaver;

beforeEach(() => {
  vi.useFakeTimers();
  writes = [];
  settled = [];
  failed = [];
  write = (_before, typed) => Promise.resolve(text(typed));
  saver = new DraftSaver({
    write: (path, before, typed) => {
      writes.push(`${path}: ${before} > ${typed}`);
      return write(before, typed);
    },
    onSettled: (path, { content }) => {
      settled.push(`${path}: ${content}`);
      return Promise.resolve();
    },
    onFailed: (error) => failed.push(error),
    waitMs: 500,
  });
  saver.open("a.ts", "0");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DraftSaver", () => {
  it("saves the first character at once and the others together", async () => {
    saver.type("1");
    expect(writes).toEqual(["a.ts: 0 > 1"]);
    await vi.advanceTimersByTimeAsync(100);
    saver.type("12");
    saver.type("123");
    expect(writes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(400);
    expect(writes).toEqual(["a.ts: 0 > 1", "a.ts: 1 > 123"]);
    expect(settled).toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(settled).toEqual(["a.ts: 123"]);
  });

  it("starts from the content the file really has", async () => {
    // The file keeps its line endings.
    write = (_before, typed) =>
      Promise.resolve(text(typed.replaceAll("\n", "\r\n")));
    saver.type("1\n");
    await vi.advanceTimersByTimeAsync(0);
    saver.type("1\n2");
    await vi.advanceTimersByTimeAsync(500);
    expect(writes.at(-1)).toBe("a.ts: 1\r\n > 1\n2");
  });

  it("saves and shows everything when asked, without waiting", async () => {
    saver.type("1");
    saver.type("12");
    expect(await saver.flush()).toBe(true);
    expect(writes).toEqual(["a.ts: 0 > 1", "a.ts: 1 > 12"]);
    expect(settled).toEqual(["a.ts: 12"]);
    // Nothing left to do later.
    await vi.advanceTimersByTimeAsync(5000);
    expect(await saver.flush()).toBe(true);
    expect([writes.length, settled.length]).toEqual([2, 1]);
  });

  it("keeps what could not be saved, and tries again", async () => {
    write = () =>
      Promise.resolve({ kind: "error", error: "agent-not-running" });
    saver.type("1");
    expect(await saver.flush()).toBe(false);
    expect(failed.length).toBeGreaterThan(0);
    expect(settled).toEqual([]);
    write = (_before, typed) => Promise.resolve(text(typed));
    expect(await saver.flush()).toBe(true);
    expect(settled).toEqual(["a.ts: 1"]);
  });

  it("reports a bridge that breaks", async () => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    write = () => Promise.reject(new Error("gone"));
    saver.type("1");
    expect(await saver.flush()).toBe(false);
    expect(failed).toContain("write-failed");
  });

  it("ignores an answer about a file that is no longer open", async () => {
    saver.type("1");
    saver.open("b.ts", "b");
    await vi.advanceTimersByTimeAsync(5000);
    expect(settled).toEqual([]);
    saver.type("b2");
    expect(writes.at(-1)).toBe("b.ts: b > b2");
  });
});
