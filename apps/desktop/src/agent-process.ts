// Entry point of the agent process (an Electron utilityProcess). The first
// argument is the app data folder; the second, only when developing, the script
// of a fake model.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  AnthropicModelClient,
  BlockNotFoundError,
  ConflictError,
  FileChangedError,
  findGit,
  lineOrigins,
  listFiles,
  readProjectFile,
  OverlappingFoldersError,
  RuleNotMetError,
  SpendingLimitError,
  StepLog,
  type ModelClient,
} from "@mane/core";
import {
  toAgentMessageSchema,
  type FromAgentMessage,
  type ReadableFile,
  type ToAgentMessage,
} from "@mane/shared";
import { openProject, workingCopyDir } from "./projects.js";
import {
  acceptWholeFile,
  decideBlock,
  sessionChanges,
  useDiskFile,
  writeUserText,
} from "./reviews.js";
import { loadScriptedModel } from "./scripted-model.js";
import { removeTestFiles, startSessionTest, testFiles } from "./tests.js";
import {
  branchSummaries,
  compareSessionBranch,
  recoverSessions,
  runSessionTurn,
  type SessionTurn,
  stepContext,
  stepPreview,
  switchSessionBranch,
} from "./turns.js";

const [, , dataDir, fakeScript] = process.argv;
if (!dataDir) throw new Error("The app data folder is missing.");
await mkdir(dataDir, { recursive: true });
const log = StepLog.open(join(dataDir, "steps.db"));

// The key stays in memory only.
const agent: {
  model: ModelClient | null;
  /** Set while a turn runs: aborting it cancels the turn. */
  turn: AbortController | null;
  /** The same for a test of an item. Only one of the two runs. */
  test: AbortController | null;
} = {
  model: fakeScript ? await loadScriptedModel(fakeScript) : null,
  turn: null,
  test: null,
};

function send(message: FromAgentMessage): void {
  process.parentPort.postMessage(message);
}

type KeyCheckRequest = Extract<ToAgentMessage, { type: "check-api-key" }>;
type Request = Exclude<
  Extract<ToAgentMessage, { requestId: string }>,
  KeyCheckRequest
>;

const logError = (message: string): void => {
  console.error(message);
};

async function startTurn(
  sessionId: string,
  ask: SessionTurn["ask"],
  data: string,
): Promise<void> {
  if (agent.turn) return;
  if (!agent.model) {
    send({
      type: "turn-ended",
      sessionId,
      turn: { status: "failed", message: "The API key is missing." },
      branches: branchSummaries(log, sessionId),
    });
    return;
  }
  agent.turn = new AbortController();
  const turn = await runSessionTurn({
    dataDir: data,
    log,
    sessionId,
    ask,
    model: agent.model,
    signal: agent.turn.signal,
    onStep: (step) => {
      send({ type: "step", sessionId, step });
    },
    logError,
  });
  agent.turn = null;
  const branches = branchSummaries(log, sessionId);
  send({ type: "turn-ended", sessionId, turn, branches });
}

/** A file of the working copy, with the step that wrote each line. */
async function readFile(
  data: string,
  sessionId: string,
  path: string,
): Promise<ReadableFile> {
  const file = await readProjectFile(workingCopyDir(data, sessionId), path);
  if (file.kind === "binary") return file;
  const step = log.headStep(sessionId)?.id ?? null;
  return {
    ...file,
    origins: lineOrigins(log, sessionId, step, path, file.content),
  };
}

async function answer(
  request: Request,
  data: string,
): Promise<FromAgentMessage> {
  const { requestId } = request;
  switch (request.type) {
    case "open-folder": {
      const project = await openProject(data, request.folder, log);
      return { type: "folder-opened", requestId, project };
    }
    case "list-files": {
      const files = await listFiles(workingCopyDir(data, request.sessionId));
      return { type: "files-listed", requestId, files };
    }
    case "read-file": {
      const file = await readFile(data, request.sessionId, request.path);
      return { type: "file-read", requestId, file };
    }
    case "write-file": {
      const { sessionId, path, before, text } = request;
      if (agent.turn) {
        return { type: "request-failed", requestId, error: "turn-running" };
      }
      await writeUserText(data, log, sessionId, path, before, text);
      const file = await readFile(data, sessionId, path);
      return { type: "file-read", requestId, file };
    }
    case "read-step": {
      const context = stepContext(log, request.sessionId, request.stepId);
      return { type: "step-read", requestId, context };
    }
    case "preview-step": {
      const { sessionId, stepId, changes } = request;
      const preview = stepPreview(log, sessionId, stepId, changes);
      return { type: "step-previewed", requestId, request: preview };
    }
    case "restart-from": {
      const { sessionId, stepId, changes, confirmed } = request;
      const refuse = (
        error: "turn-running" | "test-running" | "accepted-later",
      ) => ({ type: "request-failed", requestId, error }) as const;
      if (agent.turn) return refuse("turn-running");
      if (agent.test) return refuse("test-running");
      // Checks the step and the changes before anything moves.
      stepPreview(log, sessionId, stepId, changes);
      if (!confirmed && log.hasAcceptedAfter(stepId)) {
        return refuse("accepted-later");
      }
      return { type: "restarting", requestId };
    }
    case "start-test": {
      const { sessionId, stepId, itemId, rule } = request;
      const refuse = (error: "turn-running" | "test-running" | "test-failed") =>
        ({ type: "request-failed", requestId, error }) as const;
      if (agent.turn) return refuse("turn-running");
      if (agent.test) return refuse("test-running");
      if (!agent.model) return refuse("test-failed");
      const running = new AbortController();
      agent.test = running;
      try {
        const { test, ended } = await startSessionTest({
          log,
          sessionId,
          stepId,
          itemId,
          rule,
          model: agent.model,
          signal: running.signal,
          files: testFiles(data, sessionId, inTurn),
          logError,
          onChange: (changed) => {
            // Before the window hears of the end: it may ask something else.
            if (changed.status !== "pending") agent.test = null;
            send({ type: "test", sessionId, test: changed });
          },
        });
        void ended;
        return { type: "test-started", requestId, test };
      } catch (error) {
        agent.test = null;
        throw error;
      }
    }
    case "switch-branch": {
      const { sessionId, tipId, confirmed } = request;
      const refuse = (error: "turn-running" | "accepted-elsewhere") =>
        ({ type: "request-failed", requestId, error }) as const;
      if (agent.turn) return refuse("turn-running");
      if (!confirmed && log.hasAcceptedOutside(tipId)) {
        return refuse("accepted-elsewhere");
      }
      const shown = await switchSessionBranch(data, log, sessionId, tipId);
      return { type: "branch-switched", requestId, ...shown };
    }
    case "compare-branch": {
      const { sessionId, tipId } = request;
      // The files are being changed: there is nothing steady to compare.
      if (agent.turn) {
        return { type: "request-failed", requestId, error: "turn-running" };
      }
      const files = await compareSessionBranch(data, log, sessionId, tipId);
      return { type: "branch-compared", requestId, files };
    }
    case "list-changes": {
      const changes = await sessionChanges(data, log, request.sessionId);
      return { type: "changes-listed", requestId, changes };
    }
    case "decide-block": {
      const { sessionId, path, blockId, decision } = request;
      await decideBlock(data, log, sessionId, path, blockId, decision);
      return { type: "decided", requestId };
    }
    case "accept-file": {
      const { sessionId, path, blockIds } = request;
      await acceptWholeFile(data, log, sessionId, path, blockIds);
      return { type: "decided", requestId };
    }
    case "use-disk-file":
      await useDiskFile(data, log, request.sessionId, request.path);
      return { type: "decided", requestId };
  }
}

const FAILURES = {
  "open-folder": "folder-failed",
  "list-files": "files-failed",
  "read-file": "file-failed",
  "write-file": "write-failed",
  "read-step": "step-failed",
  "preview-step": "step-failed",
  "restart-from": "step-failed",
  "start-test": "test-failed",
  "switch-branch": "branch-failed",
  "compare-branch": "branch-failed",
  "list-changes": "review-failed",
  "decide-block": "review-failed",
  "accept-file": "review-failed",
  "use-disk-file": "review-failed",
} as const;

function failureOf(request: Request, error: unknown) {
  if (error instanceof OverlappingFoldersError) return "folder-overlaps";
  if (error instanceof FileChangedError) return "file-changed";
  if (error instanceof ConflictError) return "conflict";
  if (error instanceof BlockNotFoundError) return "block-changed";
  if (error instanceof RuleNotMetError) return "rule-not-met";
  if (error instanceof SpendingLimitError) return "test-over-limit";
  return FAILURES[request.type];
}

// One request at a time: two decisions on a file must not cross.
let queue = Promise.resolve();

/** Runs some work after what was asked before it. */
function inTurn(work: () => Promise<void>): Promise<void> {
  const done = queue.then(work);
  // A failure is for who asked: the queue goes on.
  queue = done.catch(() => undefined);
  return done;
}

async function reply(request: Request, data: string): Promise<void> {
  try {
    const message = await answer(request, data);
    send(message);
    if (request.type === "restart-from" && message.type === "restarting") {
      const { sessionId, stepId, changes } = request;
      void startTurn(sessionId, { stepId, changes }, data);
    }
  } catch (error) {
    console.error(`The request ${request.type} failed: ${String(error)}`);
    send({
      type: "request-failed",
      requestId: request.requestId,
      error: failureOf(request, error),
    });
  }
}

function startLater(sessionId: string, message: string, data: string): void {
  queue = queue.then(() => {
    // Not waited for: a turn must not hold back what is asked meanwhile.
    void startTurn(sessionId, message, data);
  });
}

/** Not in the queue: a slow network must not hold back the files. */
async function checkKey({ requestId, apiKey }: KeyCheckRequest): Promise<void> {
  // With a script the network is never used, whatever the key.
  const result = fakeScript
    ? "valid"
    : await new AnthropicModelClient(apiKey).checkKey();
  send({ type: "api-key-checked", requestId, result });
}

process.parentPort.on("message", ({ data }: { data: unknown }) => {
  const message = toAgentMessageSchema.safeParse(data);
  if (!message.success) {
    // The content is not logged: it could hold the API key.
    console.error("Rejected an invalid message from the app.");
    return;
  }
  switch (message.data.type) {
    case "set-api-key":
      // A script replaces the real model, whatever the key.
      if (!fakeScript) {
        agent.model = new AnthropicModelClient(message.data.apiKey);
      }
      break;
    case "check-api-key":
      void checkKey(message.data);
      break;
    case "send-message":
      // After what is being written: the step must start from those files.
      startLater(message.data.sessionId, message.data.message, dataDir);
      break;
    case "cancel-turn":
      agent.turn?.abort();
      break;
    case "cancel-test":
      agent.test?.abort();
      break;
    default: {
      const request = message.data;
      queue = queue.then(() => reply(request, dataDir));
    }
  }
});

log.failInterruptedComparisons();
await removeTestFiles(dataDir).catch((error: unknown) => {
  logError(`Old test files were not removed: ${String(error)}`);
});
await recoverSessions(
  dataDir,
  log,
  (sessionId, step) => {
    send({ type: "step", sessionId, step });
  },
  logError,
);
send({ type: "ready", git: await findGit(dataDir) });
