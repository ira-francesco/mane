import type Anthropic from "@anthropic-ai/sdk";
import * as z from "zod";

export type MessageRequest = Anthropic.MessageCreateParamsNonStreaming;

// Unknown fields are accepted: the API can add them at any time. An unknown
// block type is not, because nothing here would know what to do with it.
export const contentBlockSchema = z.discriminatedUnion("type", [
  z.looseObject({ type: z.literal("text"), text: z.string() }),
  z.looseObject({
    type: z.literal("tool_use"),
    id: z.string().min(1),
    name: z.string().min(1),
    input: z.unknown(),
  }),
]);

const modelResponseSchema = z.looseObject({
  content: z.array(contentBlockSchema),
  stop_reason: z.string(),
  usage: z.looseObject({
    input_tokens: z.int().nonnegative(),
    output_tokens: z.int().nonnegative(),
  }),
});

export type ContentBlock = z.output<typeof contentBlockSchema>;
export type ModelResponse = z.output<typeof modelResponseSchema>;

/**
 * Checks a response of the model. Returns the object it was given, not a copy,
 * so that the blocks can be sent back exactly as they arrived.
 */
export function parseModelResponse(data: unknown): ModelResponse {
  modelResponseSchema.parse(data);
  return data as ModelResponse;
}

export interface ModelClient {
  /** Sends `request` as it is, without adding or changing anything. */
  send(request: MessageRequest, signal?: AbortSignal): Promise<ModelResponse>;
}
