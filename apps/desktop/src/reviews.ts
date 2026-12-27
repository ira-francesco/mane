// Deciding the changes of a session: runs in the agent process.
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  acceptBlock,
  acceptFile,
  lineOrigins,
  listChanges,
  readProjectFile,
  rejectBlock,
  useOriginal,
  writeProjectFile,
  type Decision,
  type FileChange,
  type ReviewFolders,
  type StepLog,
} from "@mane/core";
import type { LineOrigin } from "@mane/shared";
import * as z from "zod";
import { baseDir, workingCopyDir } from "./projects.js";

/** What the next message must tell the model, until it has been told. */
const noticesSchema = z.array(z.string());
const MAX_NOTICE_LINES = 20;

const noticeFile = (dataDir: string, sessionId: string) =>
  join(dataDir, "sessions", sessionId, "rejected.json");

export async function readNotices(
  dataDir: string,
  sessionId: string,
): Promise<string[]> {
  try {
    const text = await readFile(noticeFile(dataDir, sessionId), "utf8");
    return noticesSchema.parse(JSON.parse(text));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function addNotice(dataDir: string, sessionId: string, notice: string) {
  const known = await readNotices(dataDir, sessionId);
  if (known.includes(notice)) return;
  const notices = [...known, notice];
  await writeFile(noticeFile(dataDir, sessionId), JSON.stringify(notices));
}

/** Those of the branch that is now active. */
export async function writeNotices(
  dataDir: string,
  sessionId: string,
  notices: readonly string[],
): Promise<void> {
  if (notices.length === 0) return clearNotices(dataDir, sessionId);
  await writeFile(noticeFile(dataDir, sessionId), JSON.stringify(notices));
}

export async function clearNotices(
  dataDir: string,
  sessionId: string,
): Promise<void> {
  await rm(noticeFile(dataDir, sessionId), { force: true });
}

export function noticeText(notices: readonly string[]): string | undefined {
  if (notices.length === 0) return undefined;
  return [
    "Note from the app: the files changed after your last step, because of the user.",
    ...notices,
  ].join("\n\n");
}

/** Without the text: it could be a file that is switched off. */
const editedNotice = (path: string) =>
  `The user changed ${path}. Read it again before editing it.`;

function revisionsOf(log: StepLog, sessionId: string, path: string) {
  const head = log.headStep(sessionId)?.id ?? null;
  return log.listFileRevisions(sessionId, head, path);
}

const hasUserEdits = (log: StepLog, sessionId: string, path: string) =>
  revisionsOf(log, sessionId, path).some(({ stepId }) => stepId === null);

async function originsOf(
  { copy }: ReviewFolders,
  log: StepLog,
  sessionId: string,
  path: string,
): Promise<LineOrigin[]> {
  const file = await readProjectFile(copy, path);
  if (file.kind === "binary") return [];
  const head = log.headStep(sessionId)?.id ?? null;
  return lineOrigins(log, sessionId, head, path, file.content);
}

/** Keeps what the user typed: in the copy, in the log and for the agent. */
export async function writeUserText(
  dataDir: string,
  log: StepLog,
  sessionId: string,
  path: string,
  before: string,
  text: string,
): Promise<void> {
  const copy = workingCopyDir(dataDir, sessionId);
  const edit = await writeProjectFile(copy, path, before, text);
  if (edit.before === edit.after) return;
  log.addUserEdit(sessionId, edit.path, edit.before, edit.after);
  // Before the first step there is nothing the agent could remember.
  if (log.headStep(sessionId)) {
    await addNotice(dataDir, sessionId, editedNotice(edit.path));
  }
}

function foldersOf(
  dataDir: string,
  log: StepLog,
  sessionId: string,
): ReviewFolders {
  const session = log.getSession(sessionId);
  if (!session) throw new Error(`Unknown session: ${sessionId}`);
  return {
    base: baseDir(dataDir, sessionId),
    copy: workingCopyDir(dataDir, sessionId),
    original: session.folder,
  };
}

export function sessionChanges(
  dataDir: string,
  log: StepLog,
  sessionId: string,
): Promise<FileChange[]> {
  return listChanges(foldersOf(dataDir, log, sessionId));
}

export async function decideBlock(
  dataDir: string,
  log: StepLog,
  sessionId: string,
  path: string,
  blockId: string,
  decision: Decision,
): Promise<void> {
  const folders = foldersOf(dataDir, log, sessionId);
  if (decision === "accept") {
    await acceptBlock(folders, path, blockId);
    log.addAcceptance(sessionId, path);
    return;
  }
  const before = await originsOf(folders, log, sessionId, path);
  const { lines, startLine } = await rejectBlock(folders, path, blockId);
  const written = before.slice(startLine - 1, startLine - 1 + lines.length);
  const ofUser =
    lines.length > 0
      ? written.some((origin) => origin.editedByUser)
      : hasUserEdits(log, sessionId, path);
  if (ofUser) {
    // Not the changes of the agent, or not only: it is not told they were.
    await addNotice(dataDir, sessionId, editedNotice(path));
    return;
  }
  const shown = lines.slice(0, MAX_NOTICE_LINES).join("\n");
  const more = lines.length > MAX_NOTICE_LINES ? "\n…" : "";
  await addNotice(
    dataDir,
    sessionId,
    lines.length > 0
      ? `Rejected in ${path}:\n${shown}${more}`
      : `Rejected a change in ${path}: the lines you removed are back.`,
  );
}

export async function acceptWholeFile(
  dataDir: string,
  log: StepLog,
  sessionId: string,
  path: string,
  blockIds: readonly string[],
): Promise<void> {
  await acceptFile(foldersOf(dataDir, log, sessionId), path, blockIds);
  log.addAcceptance(sessionId, path);
}

export async function useDiskFile(
  dataDir: string,
  log: StepLog,
  sessionId: string,
  path: string,
): Promise<void> {
  const result = await useOriginal(foldersOf(dataDir, log, sessionId), path);
  // Like an accepted change: the files of an earlier step do not have it.
  log.addAcceptance(sessionId, path);
  await addNotice(
    dataDir,
    sessionId,
    result === "left-out"
      ? `A file of the user that you are not given is already at ${path}: yours was dropped. Do not create it again.`
      : `${path} was changed by the user outside the app: your changes to it were dropped. Read it again before editing it.`,
  );
}
