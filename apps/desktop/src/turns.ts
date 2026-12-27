// Running the turns of the agent: used by the agent process.
import { join } from "node:path";
import {
  compareBranch,
  contentBlockSchema,
  describeContext,
  estimateComparison,
  listBranches,
  MOST_REQUESTS,
  previewRequest,
  recoverInterruptedSteps,
  restartTurn,
  runTurn,
  SnapshotRepository,
  switchBranch,
  wroteCode,
  type ModelClient,
  type StepLog,
} from "@mane/core";
import type {
  BranchDifference,
  BranchSummary,
  ItemChange,
  Step,
  StepContext,
  StepEntry,
  StepSummary,
  Turn,
} from "@mane/shared";
import * as z from "zod";
import { workingCopyDir } from "./projects.js";
import {
  clearNotices,
  noticeText,
  readNotices,
  writeNotices,
} from "./reviews.js";

export function snapshotsOf(dataDir: string, sessionId: string) {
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
    prompt:
      last?.kind === "user" ? String(last.editedText ?? last.content) : null,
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
    items: step.items.map(
      ({ id, kind, source, enteredAtStep, state }, index) => ({
        id,
        kind,
        source,
        enteredAtStep,
        state,
        path: items[index]?.path ? [...items[index].path] : null,
        tokens: items[index]?.tokens ?? null,
        traces: items[index]?.traces ?? null,
      }),
    ),
    settingsTokens: settings.tokens,
    inputTokens: step.usage?.inputTokens ?? null,
    test: wroteCode(step)
      ? { requests: MOST_REQUESTS, costUsd: estimateComparison(step) }
      : null,
  };
}

export function branchSummaries(
  log: StepLog,
  sessionId: string,
): BranchSummary[] {
  const head = log.headStep(sessionId)?.id;
  return listBranches(log, sessionId).map(({ tip, path, origin }) => {
    const restarted = origin.restoreTo !== null;
    const changed = new Map<string, BranchSummary["changed"][number]>();
    for (const { kind, source, state } of restarted ? origin.items : []) {
      // A file read twice is named once.
      if (state !== "on") {
        changed.set(`${kind} ${source}`, { kind, source, state });
      }
    }
    return {
      id: tip.id,
      active: tip.id === head,
      fromStep: restarted ? path.indexOf(origin) + 1 : null,
      changed: [...changed.values()],
      steps: path.length,
    };
  });
}

/** Goes to another branch. Gives what the window shows of it. */
export async function switchSessionBranch(
  dataDir: string,
  log: StepLog,
  sessionId: string,
  tipId: string,
): Promise<{ steps: StepSummary[]; branches: BranchSummary[] }> {
  const notices = await switchBranch({
    log,
    snapshots: await snapshotsOf(dataDir, sessionId),
    sessionId,
    tipId,
    notices: await readNotices(dataDir, sessionId),
  });
  await writeNotices(dataDir, sessionId, notices);
  const active = listBranches(log, sessionId).find(
    ({ tip }) => tip.id === tipId,
  );
  return {
    steps: active?.path.map(summarize) ?? [],
    branches: branchSummaries(log, sessionId),
  };
}

export async function compareSessionBranch(
  dataDir: string,
  log: StepLog,
  sessionId: string,
  tipId: string,
): Promise<BranchDifference[]> {
  const snapshots = await snapshotsOf(dataDir, sessionId);
  return compareBranch({ log, snapshots, sessionId, tipId });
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
        // A branch that did not start leaves the one of before on the screen.
        if (step.restoreTo === null) onStep(sessionId, summarize(step));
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
  /** A new message, or a step to start again from. */
  ask: string | { stepId: string; changes: readonly ItemChange[] };
  model: ModelClient;
  signal: AbortSignal;
  onStep: (step: StepSummary) => void;
  logError: (message: string) => void;
}

/** Runs one turn to its end. It does not throw: problems end the turn. */
export async function runSessionTurn(turn: SessionTurn): Promise<Turn> {
  const { dataDir, log, sessionId, onStep, logError } = turn;
  try {
    const { ask } = turn;
    const notices = await readNotices(dataDir, sessionId);
    const before = log.headStep(sessionId)?.id;
    const snapshots = await snapshotsOf(dataDir, sessionId);
    // Starting again leaves the active branch: keep it as it is now.
    if (typeof ask !== "string" && before !== undefined) {
      log.saveBranch(before, await snapshots.save(), notices);
    }
    const options = {
      sessionId,
      log,
      snapshots,
      model: turn.model,
      workTree: workingCopyDir(dataDir, sessionId),
      signal: turn.signal,
      onStep: (step: Step) => {
        onStep(summarize(step));
      },
    };
    const notice = noticeText(notices);
    // The notices are about the files of the branch that is left: not told.
    const result = await (typeof ask === "string"
      ? runTurn({
          ...options,
          message: ask,
          ...(notice !== undefined && { notice }),
        })
      : restartTurn({ ...options, ...ask }));
    // Dropped only if a step succeeded: a failed one leaves the conversation.
    if (notices.length > 0 && log.headStep(sessionId)?.id !== before) {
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
