// Messages between the main process and the agent process.
import * as z from "zod";
import {
  apiKeySchema,
  blockIdSchema,
  blockIdsSchema,
  decisionSchema,
  itemChangesSchema,
  fileChangeSchema,
  messageSchema,
  projectSchema,
  readableFileSchema,
  relativePathSchema,
  stepContextSchema,
  stepIdSchema,
  stepSummarySchema,
  turnSchema,
} from "./bridge.js";

export const toAgentMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("set-api-key"), apiKey: apiKeySchema }),
  z.strictObject({
    type: z.literal("check-api-key"),
    requestId: z.string(),
    apiKey: apiKeySchema,
  }),
  z.strictObject({
    type: z.literal("open-folder"),
    requestId: z.string(),
    folder: z.string().min(1),
  }),
  z.strictObject({
    type: z.literal("list-files"),
    requestId: z.string(),
    sessionId: z.uuid(),
  }),
  z.strictObject({
    type: z.literal("read-file"),
    requestId: z.string(),
    sessionId: z.uuid(),
    path: relativePathSchema,
  }),
  z.strictObject({
    type: z.literal("read-step"),
    requestId: z.string(),
    sessionId: z.uuid(),
    stepId: stepIdSchema,
  }),
  z.strictObject({
    type: z.literal("preview-step"),
    requestId: z.string(),
    sessionId: z.uuid(),
    stepId: stepIdSchema,
    changes: itemChangesSchema,
  }),
  z.strictObject({
    type: z.literal("send-message"),
    sessionId: z.uuid(),
    message: messageSchema,
  }),
  z.strictObject({
    type: z.literal("restart-from"),
    requestId: z.string(),
    sessionId: z.uuid(),
    stepId: stepIdSchema,
    changes: itemChangesSchema,
    /** The user agreed to decide again what was accepted later. */
    confirmed: z.boolean(),
  }),
  z.strictObject({ type: z.literal("cancel-turn") }),
  z.strictObject({
    type: z.literal("list-changes"),
    requestId: z.string(),
    sessionId: z.uuid(),
  }),
  z.strictObject({
    type: z.literal("decide-block"),
    requestId: z.string(),
    sessionId: z.uuid(),
    path: relativePathSchema,
    blockId: blockIdSchema,
    decision: decisionSchema,
  }),
  z.strictObject({
    type: z.literal("accept-file"),
    requestId: z.string(),
    sessionId: z.uuid(),
    path: relativePathSchema,
    blockIds: blockIdsSchema,
  }),
  z.strictObject({
    type: z.literal("use-disk-file"),
    requestId: z.string(),
    sessionId: z.uuid(),
    path: relativePathSchema,
  }),
]);
export type ToAgentMessage = z.infer<typeof toAgentMessageSchema>;

export const fromAgentMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ready"), git: z.boolean() }),
  z.strictObject({
    type: z.literal("api-key-checked"),
    requestId: z.string(),
    result: z.enum(["valid", "rejected", "unknown"]),
  }),
  z.strictObject({
    type: z.literal("folder-opened"),
    requestId: z.string(),
    project: projectSchema,
  }),
  z.strictObject({
    type: z.literal("step"),
    sessionId: z.uuid(),
    step: stepSummarySchema,
  }),
  z.strictObject({
    type: z.literal("turn-ended"),
    sessionId: z.uuid(),
    turn: turnSchema,
  }),
  z.strictObject({
    type: z.literal("files-listed"),
    requestId: z.string(),
    files: z.array(z.string()),
  }),
  z.strictObject({
    type: z.literal("file-read"),
    requestId: z.string(),
    file: readableFileSchema,
  }),
  z.strictObject({
    type: z.literal("step-read"),
    requestId: z.string(),
    context: stepContextSchema,
  }),
  z.strictObject({
    type: z.literal("step-previewed"),
    requestId: z.string(),
    request: z.unknown(),
  }),
  z.strictObject({
    type: z.literal("changes-listed"),
    requestId: z.string(),
    changes: z.array(fileChangeSchema),
  }),
  z.strictObject({ type: z.literal("decided"), requestId: z.string() }),
  /** The turn on the new branch starts right after this. */
  z.strictObject({ type: z.literal("restarting"), requestId: z.string() }),
  z.strictObject({
    type: z.literal("request-failed"),
    requestId: z.string(),
    error: z.enum([
      "folder-overlaps",
      "folder-failed",
      "files-failed",
      "file-failed",
      "step-failed",
      "conflict",
      "block-changed",
      "review-failed",
      "turn-running",
      "accepted-later",
    ]),
  }),
]);
export type FromAgentMessage = z.infer<typeof fromAgentMessageSchema>;
