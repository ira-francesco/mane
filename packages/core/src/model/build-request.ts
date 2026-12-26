import type Anthropic from "@anthropic-ai/sdk";
import { isBlank, ITEM_CONTROLS, type ContextItem } from "@mane/shared";
import * as z from "zod";
import type { ToolDefinition } from "../tools/index.js";
import { contentBlockSchema, type MessageRequest } from "./model-client.js";

/**
 * What a request is made of, apart from the context items. It is saved with the
 * session, so an old request can be rebuilt after the app has changed.
 */
export interface RequestParams {
  model: string;
  max_tokens: number;
  tools: ToolDefinition[];
}

/** The keys that lead to a part of the request: `["messages", 2, "content", 0]`. */
export type RequestPath = readonly (string | number)[];

export interface TracedRequest {
  request: MessageRequest;
  /**
   * Where each item went, by item id. An empty answer and an instruction
   * switched off go nowhere.
   */
  places: Map<string, RequestPath>;
}

/** Stands for a result switched off: its call must still have an answer. */
export const REMOVED_CONTENT = "[content removed]";

/** Refuses a state that this kind of item cannot have. */
function checkState({ kind, state, editedText }: ContextItem): void {
  const { canTurnOff, canEdit } = ITEM_CONTROLS[kind];
  if (state === "off" && !canTurnOff) {
    throw new Error(`An item of kind ${kind} cannot be switched off`);
  }
  if (state !== "edited") return;
  if (!canEdit) throw new Error(`An item of kind ${kind} cannot be edited`);
  if (editedText === undefined || isBlank(editedText)) {
    throw new Error("An edited item needs a text");
  }
}

function textOf(item: ContextItem): string {
  if (item.state === "off") return REMOVED_CONTENT;
  return z
    .string()
    .parse(item.state === "edited" ? item.editedText : item.content);
}

/**
 * Builds the body of a request from the context items, in their order. Pure:
 * the same input always gives the same request. It refuses what the API would
 * reject, before any money is spent.
 */
export function buildRequest(
  items: readonly ContextItem[],
  params: RequestParams,
): MessageRequest {
  return traceRequest(items, params).request;
}

/** Like `buildRequest`, noting where each item ends up. */
export function traceRequest(
  items: readonly ContextItem[],
  params: RequestParams,
): TracedRequest {
  const places = new Map<string, RequestPath>();
  const system: Anthropic.TextBlockParam[] = [];
  const messages: Anthropic.MessageParam[] = [];
  /** Tool calls of the last assistant message still without a result. */
  const unanswered = new Set<string>();
  let results: Anthropic.ToolResultBlockParam[] = [];

  // All the results of one assistant message go in a single user message.
  const closeResults = () => {
    if (unanswered.size > 0) {
      throw new Error(
        `Tool calls without a result: ${[...unanswered].join(", ")}`,
      );
    }
    if (results.length === 0) return;
    messages.push({ role: "user", content: results });
    results = [];
  };

  for (const item of items) {
    checkState(item);

    switch (item.kind) {
      case "instruction":
        if (item.state === "off") break;
        places.set(item.id, ["system", system.length]);
        system.push({ type: "text", text: textOf(item) });
        break;
      case "user":
        closeResults();
        places.set(item.id, ["messages", messages.length]);
        messages.push({ role: "user", content: textOf(item) });
        break;
      case "assistant": {
        closeResults();
        const blocks = z.array(contentBlockSchema).parse(item.content);
        // The API rejects an empty message in the middle of a conversation.
        if (blocks.length === 0) break;
        for (const block of blocks) {
          if (block.type === "tool_use") unanswered.add(block.id);
        }
        places.set(item.id, ["messages", messages.length]);
        // The saved blocks, not the parsed copy: they go back as they arrived.
        messages.push({
          role: "assistant",
          content: item.content as Anthropic.ContentBlockParam[],
        });
        break;
      }
      case "file":
      case "search":
      case "edit":
      case "tool-error": {
        const id = item.toolUseId;
        if (id === undefined || !unanswered.delete(id)) {
          throw new Error(`Result of an unknown tool call: ${item.id}`);
        }
        // The message that will hold the results is the next one.
        places.set(item.id, [
          "messages",
          messages.length,
          "content",
          results.length,
        ]);
        results.push({
          type: "tool_result",
          tool_use_id: id,
          content: textOf(item),
          ...(item.kind === "tool-error" && { is_error: true }),
        });
        break;
      }
    }
  }
  closeResults();

  if (messages[0]?.role !== "user" || messages.at(-1)?.role !== "user") {
    throw new Error("A conversation must start and end with the user");
  }

  const request: MessageRequest = {
    model: params.model,
    max_tokens: params.max_tokens,
    // Kept off: thinking blocks would tie later requests to an unchanged history.
    thinking: { type: "disabled" },
    ...(system.length > 0 && { system }),
    tools: params.tools,
    messages,
  };
  return { request, places };
}
