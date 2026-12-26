// Running the turns of the agent: used by the agent process.
import { join } from "node:path";
import {
  contentBlockSchema,
  describeContext,
  previewRequest,
  recoverInterruptedSteps,
  runTurn,
  SnapshotRepository,
  type ModelClient,
  type StepLog,
} from "@mane/core";
import type {
  ItemChange,
  Step,
  StepContext,
  StepEntry,
  StepSummary,
  Turn,
} from "@mane/shared";
import * as z from "zod";
import { workingCopyDir } from "./projects.js";
import { clearNotices, noticeText, readNotices } from "./reviews.js";

function snapshotsOf(dataDir: string, sessionId: string) {
  return SnapshotRepository.open({
    dataDir: join(dataDir, "sessions", sessionId, "git"),
    workTree: workingCopyDir(dataDir, sessionId),
  });
}

/** What the window shows of a step. */
export function summarize(step: Step): StepSummary {
  const entries: StepEntry[] = [];
  for (const item of step.newItems) {
    if (item.kind === "assistant") {
      for (const block of z.array(contentBlockSchema).parse(item.content)) {
        if (block.type === "text") {
          entries.push({ kind: "text", text: block.text });
        }
      }
    } else if (item.kind !== "instruction" && item.kind !== "user") {
      entries.push({ kind: item.kind, source: item.source });
    }
  }
  // The first step of a turn ends with the message; the others with results.
  const last = step.items.at(-1);
  return {
    id: step.id,
    status: step.status,
    prompt: last?.kind === "user" ? String(last.content) : null,
    entries,
    costUsd: step.usage?.costUsd ?? null,
  };
}

function sessionStep(log: StepLog, sessionId: string, stepId: string): Step {
  const step = log.getStep(stepId);
  if (step?.sessionId !== sessionId) throw new Error("Unknown step");
  return step;
}

/** The request of a step with some changes. Nothing is saved nor sent. */
export function stepPreview(
  log: StepLog,
  sessionId: string,
  stepId: string,
  changes: readonly ItemChange[],
): unknown {
  return previewRequest(sessionStep(log, sessionId, stepId), changes);
}

/** What the model was given in a step, which must be of this session. */
export function stepContext(
  log: StepLog,
  sessionId: string,
  stepId: string,
): StepContext {
  const step = sessionStep(log, sessionId, stepId);
  const { items, settings } = describeContext(step);
  return {
    stepId,
    request: step.request,
    items: step.items.map(({ id, kind, source, enteredAtStep }, index) => ({
      id,
      kind,
      source,
      enteredAtStep,
      path: items[index]?.path ? [...items[index].path] : null,
      tokens: items[index]?.tokens ?? null,
    })),
    settingsTokens: settings.tokens,
    inputTokens: step.usage?.inputTokens ?? null,
  };
}

/**
 * Closes the steps left open by a sudden stop and restores their files. A
 * session that cannot be recovered does not stop the others.
 */
export async function recoverSessions(
  dataDir: string,
  log: StepLog,
  onStep: (sessionId: string, step: StepSummary) => void,
  logError: (message: string) => void,
): Promise<void> {
  for (const sessionId of log.pendingSessionIds()) {
    try {
      const snapshots = await snapshotsOf(dataDir, sessionId);
      for (const step of await recoverInterruptedSteps(
        log,
        sessionId,
        snapshots,
      )) {
        onStep(sessionId, summarize(step));
      }
    } catch (error) {
      logError(`Cannot recover a session: ${String(error)}`);
    }
  }
}

export interface SessionTurn {
  dataDir: string;
  log: StepLog;
  sessionId: string;
  message: string;
  model: ModelClient;
  signal: AbortSignal;
  onStep: (step: StepSummary) => void;
  logError: (message: string) => void;
}

/** Runs one turn to its end. It does not throw: problems end the turn. */
export async function runSessionTurn(turn: SessionTurn): Promise<Turn> {
  const { dataDir, log, sessionId, onStep, logError } = turn;
  try {
    const notice = noticeText(await readNotices(dataDir, sessionId));
    const before = log.lastDoneStep(sessionId)?.id;
    const result = await runTurn({
      ...(notice !== undefined && { notice }),
      sessionId,
      message: turn.message,
      log,
      snapshots: await snapshotsOf(dataDir, sessionId),
      model: turn.model,
      workTree: workingCopyDir(dataDir, sessionId),
      signal: turn.signal,
      onStep: (step) => {
        onStep(summarize(step));
      },
    });
    // Told only if a step succeeded: a failed one leaves the conversation.
    if (notice !== undefined && log.lastDoneStep(sessionId)?.id !== before) {
      await clearNotices(dataDir, sessionId);
    }
    return result;
  } catch (error) {
    logError(`The turn failed: ${String(error)}`);
    // A step left open would block every later turn of the session.
    await recoverSessions(
      dataDir,
      log,
      (_id, step) => {
        onStep(step);
      },
      logError,
    );
    return { status: "failed", message: "The turn failed unexpectedly." };
  }
}
