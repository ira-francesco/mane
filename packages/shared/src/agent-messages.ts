// Messages between the main process and the agent process.
import * as z from "zod";
import { apiKeySchema, projectSchema } from "./bridge.js";

export const toAgentMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("set-api-key"), apiKey: apiKeySchema }),
  z.strictObject({
    type: z.literal("open-folder"),
    requestId: z.string(),
    folder: z.string().min(1),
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
    type: z.literal("folder-failed"),
    requestId: z.string(),
    error: z.enum(["folder-overlaps", "folder-failed"]),
  }),
]);
export type FromAgentMessage = z.infer<typeof fromAgentMessageSchema>;
