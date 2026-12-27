import { randomUUID } from "node:crypto";
import type {
  ContextItem,
  ItemChange,
  Session,
  Step,
  Usage,
} from "@mane/shared";
import { applyChanges, excludedFrom } from "../context.js";
import { buildRequest, type RequestParams } from "../model/build-request.js";
import {
  MAX_TOKENS,
  MODEL,
  SPENDING_LIMITS,
  type SpendingLimits,
} from "../model/config.js";
import type {
  ContentBlock,
  MessageRequest,
  ModelClient,
  ModelResponse,
} from "../model/model-client.js";
import { reachedLimit, usageOf } from "../model/pricing.js";
import type { SnapshotRepository } from "../snapshot-repo.js";
import type { StepLog } from "../step-log.js";
import {
  executeTool,
  toolDefinitions,
  type Excluded,
  type FileEdit,
} from "../tools/index.js";
import { SYSTEM_PROMPT } from "./system-prompt.js";

export const MAX_STEPS = 20;

interface LoopOptions {
  sessionId: string;
  log: StepLog;
  snapshots: Pick<SnapshotRepository, "save" | "restore">;
  model: ModelClient;
  /** The working copy the tools act on. */
  workTree: string;
  signal?: AbortSignal;
  limits?: SpendingLimits;
  maxSteps?: number;
  /** Called when a step is saved as pending, and again when it is closed. */
  onStep?: (step: Step) => void;
}

export interface TurnOptions extends LoopOptions {
  message: string;
  /** Told to the model before the message, as an item of its own. */
  notice?: string;
}

export interface RestartOptions extends LoopOptions {
  /** The step to start again from. It stays as it is. */
  stepId: string;
  /** What to change in the items it was given. */
  changes: readonly ItemChange[];
}

/** What the first request of a turn is made of. */
interface Start {
  parent: Step | null;
  items: ContextItem[];
  /** The files to start from, if not the current ones. */
  files?: string;
}

export interface TurnResult {
  status: "done" | "cancelled" | "failed" | "step-limit" | "spending-limit";
  /** Empty when done: the answer of the model is in the last step. */
  message: string;
}

/** A session with the current model and tools, saved so requests can be rebuilt. */
export function createAgentSession(log: StepLog, folder: string): Session {
  return log.createSession({
    folder,
    model: MODEL,
    params: { max_tokens: MAX_TOKENS, tools: toolDefinitions },
  });
}

const STOP_MESSAGES: Record<string, string> = {
  max_tokens: "The answer was cut off because it was too long.",
  refusal: "The model declined to answer.",
  model_context_window_exceeded: "The conversation is too long for the model.",
};

type ToolCall = Extract<ContentBlock, { type: "tool_use" }>;

/** The tools asked for, or an error if the response cannot be used. */
function toolCalls(response: ModelResponse): ToolCall[] {
  const calls = response.content.filter((block) => block.type === "tool_use");
  const reason = response.stop_reason;
  const finished = reason === "end_turn" || reason === "stop_sequence";
  if (
    (reason === "tool_use" && calls.length > 0) ||
    (finished && calls.length === 0)
  ) {
    return calls;
  }
  // Nothing is run: a cut off or odd response may hold incomplete input.
  throw new Error(
    STOP_MESSAGES[reason] ?? `The model stopped unexpectedly (${reason}).`,
  );
}

const newItem = (
  kind: ContextItem["kind"],
  source: string,
  content: unknown,
  toolUseId?: string,
): ContextItem => ({
  id: randomUUID(),
  kind,
  source,
  // Set by the log when a step first sends it.
  enteredAtStep: null,
  content,
  ...(toolUseId !== undefined && { toolUseId }),
  state: "on",
});

const RESULT_KINDS: Record<string, ContextItem["kind"]> = {
  read_file: "file",
  search: "search",
  edit_file: "edit",
};

/** The path or query of a call, to name its result. */
function sourceOf({ name, input }: ToolCall): string {
  if (typeof input === "object" && input !== null) {
    if ("path" in input && typeof input.path === "string") return input.path;
    if ("query" in input && typeof input.query === "string") return input.query;
  }
  return name;
}

/** Runs the tools in the order the model asked for them. */
async function runTools(
  calls: ToolCall[],
  workTree: string,
  signal: AbortSignal,
  excluded: Excluded,
) {
  const items: ContextItem[] = [];
  const edits: FileEdit[] = [];
  for (const call of calls) {
    signal.throwIfAborted();
    const result = await executeTool(workTree, call.name, call.input, excluded);
    const kind = result.isError
      ? "tool-error"
      : (RESULT_KINDS[call.name] ?? "tool-error");
    const source = result.source ?? sourceOf(call);
    items.push(newItem(kind, source, result.content, call.id));
    if (result.edit) edits.push(result.edit);
  }
  signal.throwIfAborted();
  return { items, edits };
}

/** Answers one message of the user, going on from the head of the session. */
export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const parent = options.log.headStep(options.sessionId);
  return runSteps(options, {
    parent,
    items: [
      ...(parent
        ? [...parent.items, ...parent.newItems]
        : [newItem("instruction", "system-prompt", SYSTEM_PROMPT)]),
      ...(options.notice !== undefined
        ? [newItem("user", "rejected-changes", options.notice)]
        : []),
      newItem("user", "message", options.message),
    ],
  });
}

/**
 * Asks again what a step was asked, with some changes: a sibling of that step
 * starts a new branch, from the same files. If its first step does not succeed
 * there is no new branch: files and conversation are again the ones of before.
 */
export async function restartTurn(
  options: RestartOptions,
): Promise<TurnResult> {
  const { log, sessionId, stepId, changes } = options;
  const step = log.getStep(stepId);
  if (step?.sessionId !== sessionId) throw new Error("Unknown step");
  if (step.status === "pending") throw new Error("The step is still running");
  const items = applyChanges(step.items, changes).map((item) =>
    // What was new in that step is new in its sibling.
    item.enteredAtStep === stepId ? { ...item, enteredAtStep: null } : item,
  );
  return runSteps(options, {
    parent: step.parentId === null ? null : log.getStep(step.parentId),
    items,
    files: step.filesBefore,
  });
}

/**
 * Goes on step by step until the model stops asking for tools. A step that
 * fails or is cancelled leaves the files as they were before it. Errors of the log or of the snapshots are thrown: the step stays
 * pending and is recovered at the next start.
 */
async function runSteps(
  options: LoopOptions,
  start: Start,
): Promise<TurnResult> {
  const { sessionId, log, snapshots, model, workTree, onStep } = options;
  const signal = options.signal ?? new AbortController().signal;
  const limits = options.limits ?? SPENDING_LIMITS;
  // A function, because it can turn true during any `await`.
  const isCancelled = () => signal.aborted;

  const session = log.getSession(sessionId);
  if (!session) throw new Error(`Unknown session: ${sessionId}`);
  const params = { ...session.params, model: session.model } as RequestParams;

  let { parent, items, files } = start;

  for (let count = 0; count < (options.maxSteps ?? MAX_STEPS); count++) {
    if (isCancelled()) return { status: "cancelled", message: "Cancelled." };
    const limit = reachedLimit(log, sessionId, limits);
    if (limit !== null) return { status: "spending-limit", message: limit };

    const request = buildRequest(items, params);
    const current = await snapshots.save();
    const filesBefore = files ?? current;
    const step = log.createStep({
      sessionId,
      parentId: parent?.id ?? null,
      items,
      request,
      filesBefore,
      // Saved before the files are touched: a sudden stop can be undone.
      ...(files !== undefined && { restoreTo: current }),
    });

    let response: ModelResponse | null = null;
    let usage: Usage | null = null;
    let closed: Step;
    let finished: boolean;
    try {
      onStep?.(step);
      if (files !== undefined) await snapshots.restore(files);
      // Exactly the request that was saved.
      response = await model.send(step.request as MessageRequest, signal);
      usage = usageOf(session.model, response.usage);
      const calls = toolCalls(response);
      const tools = await runTools(
        calls,
        workTree,
        signal,
        excludedFrom(step.items),
      );
      finished = calls.length === 0;
      closed = log.completeStep(step.id, {
        status: "done",
        response,
        usage,
        newItems: [
          newItem("assistant", "assistant", response.content),
          ...tools.items,
        ],
        filesAfter: await snapshots.save(),
        edits: tools.edits,
      });
    } catch (error) {
      await snapshots.restore(current);
      const status = isCancelled() ? "cancelled" : "failed";
      // The usage is kept: a failed answer was paid for too.
      const failed = log.completeStep(step.id, {
        status,
        response,
        usage,
        newItems: [],
        filesAfter: null,
        edits: [],
      });
      onStep?.(failed);
      const reason = error instanceof Error ? error.message : String(error);
      return {
        status,
        message: status === "cancelled" ? "Cancelled." : reason,
      };
    }

    onStep?.(closed);
    if (finished) return { status: "done", message: "" };
    parent = closed;
    files = undefined;
    items = [...closed.items, ...closed.newItems];
  }

  return {
    status: "step-limit",
    message: "The step limit of one turn was reached.",
  };
}
