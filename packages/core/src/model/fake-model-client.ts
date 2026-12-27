import { createHash } from "node:crypto";
import {
  parseModelResponse,
  type MessageRequest,
  type ModelClient,
  type ModelResponse,
} from "./model-client.js";

/**
 * Tells which request an answer belongs to. The repetitions go a few at a time,
 * so the order in which they ask is not always the same.
 */
export function messagesKey({ messages }: Pick<MessageRequest, "messages">) {
  return createHash("sha256").update(JSON.stringify(messages)).digest("hex");
}

/** A model that answers from a script. Used by the tests, never the network. */
export class FakeModelClient implements ModelClient {
  /** Copies of the requests received, in order. */
  readonly requests: MessageRequest[] = [];
  private readonly script: unknown[];

  constructor(script: readonly unknown[]) {
    this.script = [...script];
  }

  send(request: MessageRequest, signal?: AbortSignal): Promise<ModelResponse> {
    // Inside the executor, every failure is a rejected promise, as with a real client.
    return new Promise((resolve) => {
      signal?.throwIfAborted();
      this.requests.push(structuredClone(request));
      if (this.script.length === 0)
        throw new Error("The fake model has no answer left");
      resolve(parseModelResponse(this.script.shift()));
    });
  }
}
