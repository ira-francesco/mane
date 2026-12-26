// Opening a folder: runs in the agent process.
import { randomUUID } from "node:crypto";
import { cp, mkdir, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  createAgentSession,
  createWorkingCopy,
  type StepLog,
} from "@mane/core";
import type { Project } from "@mane/shared";

/** Where the working copy of a session is, inside the app data folder. */
export function workingCopyDir(dataDir: string, sessionId: string): string {
  return join(dataDir, "sessions", sessionId, "copy");
}

/** The versions of the files agreed with the user, to review the changes. */
export function baseDir(dataDir: string, sessionId: string): string {
  return join(dataDir, "sessions", sessionId, "base");
}

/** Copies the folder and creates its session. The folder is only read. */
export async function openProject(
  dataDir: string,
  folder: string,
  log: StepLog,
): Promise<Project> {
  const sessions = join(dataDir, "sessions");
  // The session is saved only after a successful copy, so no empty ones stay.
  const pending = join(sessions, `opening-${randomUUID()}`);
  await mkdir(sessions, { recursive: true });
  try {
    const report = await createWorkingCopy(folder, join(pending, "copy"));
    await cp(join(pending, "copy"), join(pending, "base"), {
      recursive: true,
    });
    const session = createAgentSession(log, folder);
    await rename(pending, join(sessions, session.id));
    return {
      id: session.id,
      name: basename(folder) || folder,
      copiedFiles: report.copied.length,
      skippedItems: report.skipped.length,
    };
  } finally {
    await rm(pending, { recursive: true, force: true });
  }
}
