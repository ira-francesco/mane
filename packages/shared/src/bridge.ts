import * as z from "zod";

export const agentStatusSchema = z.enum(["starting", "running", "crashed"]);
export type AgentStatus = z.infer<typeof agentStatusSchema>;

/**
 * An API key as typed by the user. Only its shape is checked: trying it would
 * need a paid request to the model.
 */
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

/** Everything the window knows. The API key itself is never part of it. */
export const appStateSchema = z.strictObject({
  agent: agentStatusSchema,
  /** `memory`: usable, but it will be asked again at the next start. */
  apiKey: z.enum(["missing", "saved", "memory"]),
  /** `null` until the agent has looked for Git. */
  git: z.boolean().nullable(),
  project: projectSchema.nullable(),
  /** The steps of the session, oldest first. */
  steps: z.array(stepSummarySchema),
  /** The last turn asked. */
  turn: turnSchema.nullable(),
});
export type AppState = z.infer<typeof appStateSchema>;

export const commandErrorSchema = z.enum([
  "agent-not-running",
  "git-missing",
  "folder-overlaps",
  "folder-failed",
  "key-not-saved",
  "no-project",
  "files-failed",
  "file-failed",
  "key-missing",
  "turn-running",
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

export const fileContentSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text"), content: z.string() }),
  z.strictObject({ kind: z.literal("binary") }),
  z.strictObject({ kind: z.literal("error"), error: commandErrorSchema }),
]);
export type FileContentResult = z.infer<typeof fileContentSchema>;

/** A path inside the opened folder. Whether it is allowed is checked later. */
export const relativePathSchema = z.string().min(1).max(4096);

/** Names of the messages between the window and the main process. */
export const IPC = {
  getState: "app:get-state",
  restartAgent: "agent:restart",
  setApiKey: "app:set-api-key",
  openFolder: "app:open-folder",
  listFiles: "app:list-files",
  readFile: "app:read-file",
  sendMessage: "app:send-message",
  cancelTurn: "app:cancel-turn",
  state: "app:state",
} as const;

/** Arguments of the window commands: anything else is rejected. */
export const noArgumentsSchema = z.tuple([]);
export const setApiKeyArgumentsSchema = z.tuple([apiKeySchema]);
export const readFileArgumentsSchema = z.tuple([relativePathSchema]);
export const sendMessageArgumentsSchema = z.tuple([messageSchema]);

/**
 * What the preload script exposes as `window.agentApi`. The values are
 * `unknown` on purpose: the interface validates them before using them.
 */
export interface PreloadApi {
  getState(): Promise<unknown>;
  restartAgent(): Promise<unknown>;
  setApiKey(apiKey: string): Promise<unknown>;
  /** The folder is chosen in a system window, never passed as text. */
  openFolder(): Promise<unknown>;
  listFiles(): Promise<unknown>;
  readFile(path: string): Promise<unknown>;
  sendMessage(message: string): Promise<unknown>;
  cancelTurn(): Promise<unknown>;
  /** Returns a function that removes the listener. */
  onState(listener: (state: unknown) => void): () => void;
}

/** The only way the interface talks to the outside world. */
export interface AppBridge {
  getState(): Promise<AppState>;
  restartAgent(): Promise<void>;
  setApiKey(apiKey: string): Promise<CommandResult>;
  openFolder(): Promise<CommandResult>;
  /** The files of the working copy of the opened folder. */
  listFiles(): Promise<FileList>;
  readFile(path: string): Promise<FileContentResult>;
  /** Resolves once the turn has started; its steps arrive with the state. */
  sendMessage(message: string): Promise<CommandResult>;
  cancelTurn(): Promise<void>;
  /** Returns a function that removes the listener. */
  onState(listener: (state: AppState) => void): () => void;
}
