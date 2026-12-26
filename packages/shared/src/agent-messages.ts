// Messages between the main process and the agent process.
import * as z from "zod";
import { apiKeySchema, projectSchema, relativePathSchema } from "./bridge.js";

export const toAgentMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("set-api-key"), apiKey: apiKeySchema }),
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
]);
export type ToAgentMessage = z.infer<typeof toAgentMessageSchema>;

export const fromAgentMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ready"), git: z.boolean() }),
  z.strictObject({
    type: z.literal("folder-opened"),
    requestId: z.string(),
    project: projectSchema,
  }),
  z.strictObject({
    type: z.literal("files-listed"),
    requestId: z.string(),
    files: z.array(z.string()),
  }),
  z.strictObject({
    type: z.literal("file-read"),
    requestId: z.string(),
    file: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("text"), content: z.string() }),
      z.strictObject({ kind: z.literal("binary") }),
    ]),
  }),
  z.strictObject({
    type: z.literal("request-failed"),
    requestId: z.string(),
    error: z.enum([
      "folder-overlaps",
      "folder-failed",
      "files-failed",
      "file-failed",
    ]),
  }),
]);
export type FromAgentMessage = z.infer<typeof fromAgentMessageSchema>;
