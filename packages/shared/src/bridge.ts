import * as z from "zod";
import {
  contextItemSchema,
  itemChangeSchema,
  lineOriginSchema,
  mistakeRuleSchema,
  stepStatusSchema,
  verdictSchema,
  type ItemChange,
  type MistakeRule,
} from "./step.js";

export const agentStatusSchema = z.enum(["starting", "running", "crashed"]);
export type AgentStatus = z.infer<typeof agentStatusSchema>;

/** An API key as typed by the user. Only its shape is checked here. */
export const apiKeySchema = z.string().trim().min(10).max(500).regex(/^\S+$/);

export const projectSchema = z.strictObject({
  /** The id of the session: it changes at every opening. */
  id: z.uuid(),
  /** Name of the opened folder. */
  name: z.string(),
  copiedFiles: z.int().nonnegative(),
  /** Files and folders left out; a skipped folder counts once. */
  skippedItems: z.int().nonnegative(),
});
export type Project = z.infer<typeof projectSchema>;

/** Something a step did: what the model said or a tool it used. */
export const stepEntrySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text"), text: z.string() }),
  z.strictObject({
    kind: z.enum(["file", "search", "edit", "tool-error"]),
    /** Path or query. */
    source: z.string(),
  }),
]);
export type StepEntry = z.infer<typeof stepEntrySchema>;

/** A step as the window shows it: never the request nor the file contents. */
export const stepSummarySchema = z.strictObject({
  id: z.string(),
  status: z.enum(["pending", "done", "failed", "cancelled"]),
  /** The message of the user, on the first step of a turn. */
  prompt: z.string().nullable(),
  entries: z.array(stepEntrySchema),
  costUsd: z.number().nonnegative().nullable(),
});
export type StepSummary = z.infer<typeof stepSummarySchema>;

export const turnSchema = z.strictObject({
  status: z.enum([
    "running",
    "done",
    "cancelled",
    "failed",
    "step-limit",
    "spending-limit",
  ]),
  /** Why it did not end well; empty otherwise. */
  message: z.string(),
});
export type Turn = z.infer<typeof turnSchema>;

export const messageSchema = z.string().trim().min(1).max(20_000);

/** One path in the tree of the steps, told apart by where it started. */
export const branchSummarySchema = z.strictObject({
  /** Its last step. */
  id: z.string(),
  active: z.boolean(),
  /** The step it was started again from; `null` for the first one. */
  fromStep: z.int().positive().nullable(),
  /** What the user had changed when it started. */
  changed: z.array(
    z.strictObject({
      kind: contextItemSchema.shape.kind,
      source: z.string(),
      state: z.enum(["off", "edited"]),
    }),
  ),
  steps: z.int().positive(),
});
export type BranchSummary = z.infer<typeof branchSummarySchema>;

/** A file that is not the same on two branches. */
export const branchDifferenceSchema = z.strictObject({
  path: z.string(),
  /** On the active branch; `null` if it is not there. */
  current: z.string().nullable(),
  other: z.string().nullable(),
  binary: z.boolean(),
});
export type BranchDifference = z.infer<typeof branchDifferenceSchema>;

const testCountsSchema = z.strictObject({
  mistake: z.int().nonnegative(),
  "no-mistake": z.int().nonnegative(),
  unusable: z.int().nonnegative(),
});

/**
 * An item put to the test, as the window shows it. The core calls it a
 * comparison: here that name is taken by the one between two branches.
 */
export const itemTestSchema = z.strictObject({
  id: z.string(),
  stepId: z.string(),
  itemId: z.string(),
  rule: mistakeRuleSchema,
  /** `pending` while it runs. */
  status: stepStatusSchema,
  /** Only if `done`. */
  verdict: verdictSchema.nullable(),
  /** The most answers each side can have. */
  repeats: z.int().positive(),
  counts: z.strictObject({ with: testCountsSchema, without: testCountsSchema }),
  /** Of the answers that arrived. */
  costUsd: z.number().nonnegative(),
  /** Why it failed; empty otherwise. */
  message: z.string(),
});
export type ItemTest = z.infer<typeof itemTestSchema>;

/** Everything the window knows. The API key itself is never part of it. */
export const appStateSchema = z.strictObject({
  agent: agentStatusSchema,
  /** `memory`: usable, but it will be asked again at the next start. */
  apiKey: z.enum(["missing", "saved", "memory"]),
  /** `null` until the agent has looked for Git. */
  git: z.boolean().nullable(),
  project: projectSchema.nullable(),
  /** The steps of the active branch, oldest first. */
  steps: z.array(stepSummarySchema),
  /** In the order they were born. */
  branches: z.array(branchSummarySchema),
  /** True while the app asks before closing with changes left to decide. */
  closing: z.boolean(),
  /** The last turn asked. */
  turn: turnSchema.nullable(),
  /** The tests of the opened folder, oldest first. One at a time runs. */
  tests: z.array(itemTestSchema),
});
export type AppState = z.infer<typeof appStateSchema>;

export const commandErrorSchema = z.enum([
  "agent-not-running",
  "git-missing",
  "folder-overlaps",
  "folder-failed",
  "key-not-saved",
  "key-rejected",
  "key-not-checked",
  "no-project",
  "files-failed",
  "file-failed",
  "step-failed",
  "key-missing",
  "turn-running",
  "test-running",
  "test-failed",
  "test-over-limit",
  "rule-not-met",
  "conflict",
  "block-changed",
  "review-failed",
  "unreviewed-changes",
  "accepted-later",
  "accepted-elsewhere",
  "branch-failed",
  "file-changed",
  "write-failed",
]);
export type CommandError = z.infer<typeof commandErrorSchema>;

export const commandResultSchema = z.strictObject({
  error: commandErrorSchema.nullable(),
});
export type CommandResult = z.infer<typeof commandResultSchema>;

export const fileListSchema = z.strictObject({
  error: commandErrorSchema.nullable(),
  /** Relative paths with `/` separators. */
  files: z.array(z.string()),
});
export type FileList = z.infer<typeof fileListSchema>;

export const readableFileSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("text"),
    content: z.string(),
    /** Who wrote each line of this very content. */
    origins: z.array(lineOriginSchema),
  }),
  z.strictObject({ kind: z.literal("binary") }),
]);
export type ReadableFile = z.infer<typeof readableFileSchema>;

export const fileContentSchema = z.discriminatedUnion("kind", [
  ...readableFileSchema.options,
  z.strictObject({ kind: z.literal("error"), error: commandErrorSchema }),
]);
export type FileContentResult = z.infer<typeof fileContentSchema>;

/** What the model was given in one step. The API key is never in a request. */
export const stepContextSchema = z.strictObject({
  stepId: z.string(),
  /** The saved request, as it was sent. */
  request: z.unknown(),
  /** In the order of the request. The text of each is in the request. */
  items: z.array(
    z.strictObject({
      id: z.string(),
      kind: contextItemSchema.shape.kind,
      source: z.string(),
      enteredAtStep: z.string().nullable(),
      /** How it was sent: the user may have changed it when starting again. */
      state: contextItemSchema.shape.state,
      /** What would be left of it if it were off; `null` if it cannot be. */
      traces: z
        .strictObject({
          model: z.boolean(),
          /** Ids of the search results with lines of the file. */
          searches: z.array(z.string()),
        })
        .nullable(),
      /** Keys that lead to it in the request; `null` if it left nothing. */
      path: z.array(z.union([z.string(), z.int().nonnegative()])).nullable(),
      /** An estimate. */
      tokens: z.int().nonnegative().nullable(),
    }),
  ),
  /** Of the tools and parameters. An estimate too. */
  settingsTokens: z.int().nonnegative().nullable(),
  /** Counted by the API; `null` without an answer. */
  inputTokens: z.int().nonnegative().nullable(),
  /**
   * The most that testing one of its items takes; the cost is an estimate.
   * `null` if the model wrote no code in this step: nothing can be compared.
   */
  test: z
    .strictObject({
      requests: z.int().positive(),
      costUsd: z.number().nonnegative(),
    })
    .nullable(),
});
export type StepContext = z.infer<typeof stepContextSchema>;

export const stepContextResultSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("context"), context: stepContextSchema }),
  z.strictObject({ kind: z.literal("error"), error: commandErrorSchema }),
]);
export type StepContextResult = z.infer<typeof stepContextResultSchema>;

/** The request a step would have with some changes. It is not sent. */
export const stepPreviewResultSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("preview"), request: z.unknown() }),
  z.strictObject({ kind: z.literal("error"), error: commandErrorSchema }),
]);
export type StepPreviewResult = z.infer<typeof stepPreviewResultSchema>;

export const comparisonResultSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("comparison"),
    files: z.array(branchDifferenceSchema),
  }),
  z.strictObject({ kind: z.literal("error"), error: commandErrorSchema }),
]);
export type ComparisonResult = z.infer<typeof comparisonResultSchema>;

export const stepIdSchema = z.string().min(1).max(64);
export const itemIdSchema = z.string().min(1).max(64);
export const itemChangesSchema = z.array(itemChangeSchema).max(1000);

export const changeBlockSchema = z.strictObject({
  id: z.string().min(1).max(64),
  startLine: z.int().positive(),
  removed: z.array(z.string()),
  added: z.array(z.string()),
  /** Unchanged lines around the block. */
  before: z.array(z.string()),
  after: z.array(z.string()),
});
export type ChangeBlock = z.infer<typeof changeBlockSchema>;

export const fileChangeSchema = z.strictObject({
  path: z.string(),
  isNew: z.boolean(),
  /** The user's file changed outside the app. */
  conflict: z.boolean(),
  /** The file in the way is one the agent is not given. */
  leftOut: z.boolean(),
  blocks: z.array(changeBlockSchema),
});
export type FileChange = z.infer<typeof fileChangeSchema>;

export const changeListSchema = z.strictObject({
  error: commandErrorSchema.nullable(),
  changes: z.array(fileChangeSchema),
});
export type ChangeList = z.infer<typeof changeListSchema>;

export const decisionSchema = z.enum(["accept", "reject"]);
export type Decision = z.infer<typeof decisionSchema>;

export const blockIdSchema = z.string().min(1).max(64);
export const blockIdsSchema = z.array(blockIdSchema).min(1).max(100_000);

/** A path inside the opened folder. Whether it is allowed is checked later. */
export const relativePathSchema = z.string().min(1).max(4096);

/** The text of a file, as the user writes it. */
export const fileTextSchema = z.string().max(5_000_000);

/** Names of the messages between the window and the main process. */
export const IPC = {
  getState: "app:get-state",
  restartAgent: "agent:restart",
  setApiKey: "app:set-api-key",
  openFolder: "app:open-folder",
  listFiles: "app:list-files",
  readFile: "app:read-file",
  writeFile: "app:write-file",
  readStep: "app:read-step",
  previewStep: "app:preview-step",
  sendMessage: "app:send-message",
  restartFrom: "app:restart-from",
  switchBranch: "app:switch-branch",
  compareBranch: "app:compare-branch",
  cancelTurn: "app:cancel-turn",
  startTest: "app:start-test",
  cancelTest: "app:cancel-test",
  listChanges: "app:list-changes",
  decideBlock: "app:decide-block",
  acceptFile: "app:accept-file",
  useDiskFile: "app:use-disk-file",
  answerClose: "app:answer-close",
  state: "app:state",
} as const;

/** Arguments of the window commands: anything else is rejected. */
export const noArgumentsSchema = z.tuple([]);
export const setApiKeyArgumentsSchema = z.tuple([apiKeySchema]);
export const readFileArgumentsSchema = z.tuple([relativePathSchema]);
export const writeFileArgumentsSchema = z.tuple([
  relativePathSchema,
  fileTextSchema,
  fileTextSchema,
]);
export const readStepArgumentsSchema = z.tuple([stepIdSchema]);
export const previewStepArgumentsSchema = z.tuple([
  stepIdSchema,
  itemChangesSchema,
]);
export const sendMessageArgumentsSchema = z.tuple([messageSchema]);
export const restartFromArgumentsSchema = z.tuple([
  stepIdSchema,
  itemChangesSchema,
  z.boolean(),
]);
export const startTestArgumentsSchema = z.tuple([
  stepIdSchema,
  itemIdSchema,
  mistakeRuleSchema,
]);
export const switchBranchArgumentsSchema = z.tuple([stepIdSchema, z.boolean()]);
export const compareBranchArgumentsSchema = z.tuple([stepIdSchema]);
export const answerCloseArgumentsSchema = z.tuple([z.boolean()]);
export const openFolderArgumentsSchema = z.tuple([z.boolean()]);
export const decideBlockArgumentsSchema = z.tuple([
  relativePathSchema,
  blockIdSchema,
  decisionSchema,
]);
export const acceptFileArgumentsSchema = z.tuple([
  relativePathSchema,
  blockIdsSchema,
]);
export const useDiskFileArgumentsSchema = z.tuple([relativePathSchema]);

/**
 * What the preload script exposes as `window.agentApi`. The values are
 * `unknown` on purpose: the interface validates them before using them.
 */
export interface PreloadApi {
  getState(): Promise<unknown>;
  restartAgent(): Promise<unknown>;
  setApiKey(apiKey: string): Promise<unknown>;
  /** The folder is chosen in a system window, never passed as text. */
  openFolder(discardChanges: boolean): Promise<unknown>;
  listFiles(): Promise<unknown>;
  readFile(path: string): Promise<unknown>;
  writeFile(path: string, before: string, text: string): Promise<unknown>;
  readStep(stepId: string): Promise<unknown>;
  previewStep(stepId: string, changes: ItemChange[]): Promise<unknown>;
  sendMessage(message: string): Promise<unknown>;
  restartFrom(
    stepId: string,
    changes: ItemChange[],
    confirmed: boolean,
  ): Promise<unknown>;
  switchBranch(tipId: string, confirmed: boolean): Promise<unknown>;
  compareBranch(tipId: string): Promise<unknown>;
  cancelTurn(): Promise<unknown>;
  startTest(
    stepId: string,
    itemId: string,
    rule: MistakeRule,
  ): Promise<unknown>;
  cancelTest(): Promise<unknown>;
  listChanges(): Promise<unknown>;
  decideBlock(
    path: string,
    blockId: string,
    decision: Decision,
  ): Promise<unknown>;
  acceptFile(path: string, blockIds: string[]): Promise<unknown>;
  useDiskFile(path: string): Promise<unknown>;
  answerClose(close: boolean): Promise<unknown>;
  /** Returns a function that removes the listener. */
  onState(listener: (state: unknown) => void): () => void;
}

/** The only way the interface talks to the outside world. */
export interface AppBridge {
  getState(): Promise<AppState>;
  restartAgent(): Promise<void>;
  /** Asks the API about the key: a rejected one is not kept. */
  setApiKey(apiKey: string): Promise<CommandResult>;
  /**
   * Refused with `unreviewed-changes` if some are waiting, unless the user
   * agreed to leave them.
   */
  openFolder(discardChanges: boolean): Promise<CommandResult>;
  /** The files of the working copy of the opened folder. */
  listFiles(): Promise<FileList>;
  readFile(path: string): Promise<FileContentResult>;
  /**
   * Writes what the user typed in the working copy, never in their own file.
   * `before` is the content it was typed on, as it was read: refused with
   * `file-changed` if it is no longer that. `text` may have only `\n`: the file
   * keeps its line endings. Gives the file as it is now.
   */
  writeFile(
    path: string,
    before: string,
    text: string,
  ): Promise<FileContentResult>;
  /** What the model was given in a step of the opened folder. */
  readStep(stepId: string): Promise<StepContextResult>;
  /** Changes nothing and sends nothing to the model. */
  previewStep(
    stepId: string,
    changes: ItemChange[],
  ): Promise<StepPreviewResult>;
  /** Resolves once the turn has started; its steps arrive with the state. */
  sendMessage(message: string): Promise<CommandResult>;
  /**
   * Asks again what a step was asked, with some changes, on a new branch.
   * Refused with `accepted-later` if the user accepted changes after that step,
   * unless they agreed to decide them again.
   */
  restartFrom(
    stepId: string,
    changes: ItemChange[],
    confirmed: boolean,
  ): Promise<CommandResult>;
  /**
   * Goes to another branch: its files come back as they were left. Refused with
   * `accepted-elsewhere` if the user accepted changes it does not have, unless
   * they agreed to decide them again.
   */
  switchBranch(tipId: string, confirmed: boolean): Promise<CommandResult>;
  /** The files that differ between the active branch and another one. */
  compareBranch(tipId: string): Promise<ComparisonResult>;
  cancelTurn(): Promise<void>;
  /**
   * Asks again what a step was asked, with an item and without it, and counts
   * the mistakes. It changes no file and no branch. Resolves once it has
   * started; its answers arrive with the state. Refused with `rule-not-met` if
   * the saved answer has no such mistake.
   */
  startTest(
    stepId: string,
    itemId: string,
    rule: MistakeRule,
  ): Promise<CommandResult>;
  cancelTest(): Promise<void>;
  /** What the agent changed and the user has not decided yet. */
  listChanges(): Promise<ChangeList>;
  /** Accepting writes the block into the user's file. */
  decideBlock(
    path: string,
    blockId: string,
    decision: Decision,
  ): Promise<CommandResult>;
  /** Accepts a whole file, if its blocks are still those the user was shown. */
  acceptFile(path: string, blockIds: string[]): Promise<CommandResult>;
  /** Drops the changes of the agent to a file changed outside the app. */
  useDiskFile(path: string): Promise<CommandResult>;
  /** The answer of the user to the question asked before closing. */
  answerClose(close: boolean): Promise<void>;
  /** Returns a function that removes the listener. */
  onState(listener: (state: AppState) => void): () => void;
}
