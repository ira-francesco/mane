import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { OverlappingFoldersError, StepLog } from "@mane/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openProject, workingCopyDir } from "./projects.js";

let base: string;
let log: StepLog;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "mane-projects-"));
  log = StepLog.open(join(base, "steps.db"));
});

afterEach(async () => {
  log.close();
  await rm(base, { recursive: true, force: true });
});

describe("openProject", () => {
  it("copies the folder, without secrets, and creates a session", async () => {
    const folder = join(base, "project");
    const data = join(base, "data");
    await mkdir(folder);
    await writeFile(join(folder, "a.ts"), "export {};\n");
    await writeFile(join(folder, ".env"), "SECRET=1\n");

    const project = await openProject(data, folder, log);

    expect(project).toEqual({
      id: project.id,
      name: basename(folder),
      copiedFiles: 1,
      skippedItems: 1,
    });
    expect(await readdir(workingCopyDir(data, project.id))).toEqual(["a.ts"]);
    expect(log.getSession(project.id)?.folder).toBe(folder);
  });

  it("refuses a folder that contains the app data, and leaves nothing", async () => {
    const data = join(base, "data");
    await expect(openProject(data, base, log)).rejects.toThrow(
      OverlappingFoldersError,
    );
    expect(await readdir(join(data, "sessions"))).toEqual([]);
  });
});
