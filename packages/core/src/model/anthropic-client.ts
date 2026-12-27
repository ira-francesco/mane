import Anthropic from "@anthropic-ai/sdk";
import {
  parseModelResponse,
  type MessageRequest,
  type ModelClient,
  type ModelResponse,
} from "./model-client.js";

const API_URL = "https://api.anthropic.com";

/** A failure of the request, with a message that can be shown to the user. */
export class ModelError extends Error {
  override readonly name = "ModelError";
}

/** `unknown`: the API could not be asked, or it gave another answer. */
export type KeyCheck = "valid" | "rejected" | "unknown";

const KEY_CHECK_MS = 10_000;

export interface AnthropicClientOptions {
  /** Replaces the network in the tests. */
  fetch?: typeof fetch;
  maxRetries?: number;
}

/**
 * The real model. The API key stays in private fields, and no error carries it:
 * the errors of the SDK are never passed on, only messages written here.
 */
export class AnthropicModelClient implements ModelClient {
  readonly #client: Anthropic;
  readonly #apiKey: string;

  constructor(apiKey: string, options: AnthropicClientOptions = {}) {
    this.#apiKey = apiKey.trim();
    if (this.#apiKey === "") throw new ModelError("The API key is missing.");
    this.#client = new Anthropic({
      ...options,
      apiKey: this.#apiKey,
      // Set here so that environment variables cannot send the key elsewhere,
      // add another credential or log the requests.
      authToken: null,
      baseURL: API_URL,
      logLevel: "off",
    });
  }

  async send(
    request: MessageRequest,
    signal?: AbortSignal,
  ): Promise<ModelResponse> {
    let response: unknown;
    try {
      response = await this.#client.messages.create(
        request,
        signal ? { signal } : {},
      );
    } catch (error) {
      throw new ModelError(this.#describe(error));
    }
    try {
      return parseModelResponse(response);
    } catch {
      throw new ModelError("The model sent a response that could not be read.");
    }
  }

  /** Asks for the list of models: a request that generates no text. */
  async checkKey(): Promise<KeyCheck> {
    try {
      await this.#client.models.list(
        { limit: 1 },
        { maxRetries: 0, timeout: KEY_CHECK_MS },
      );
      return "valid";
    } catch (error) {
      return error instanceof Anthropic.AuthenticationError
        ? "rejected"
        : "unknown";
    }
  }

  #describe(error: unknown): string {
    if (error instanceof Anthropic.APIUserAbortError)
      return "Request cancelled.";
    if (error instanceof Anthropic.APIConnectionTimeoutError)
      return "The API took too long.";
    if (error instanceof Anthropic.APIConnectionError) {
      return "Could not reach the API. Check the connection.";
    }
    if (error instanceof Anthropic.AuthenticationError)
      return "The API key is not valid.";
    if (error instanceof Anthropic.PermissionDeniedError) {
      return "The API key is not allowed to do this.";
    }
    if (error instanceof Anthropic.RateLimitError) {
      return "Too many requests. Wait a moment and try again.";
    }
    if (error instanceof Anthropic.InternalServerError) {
      return "The API is not available right now. Try again later.";
    }
    // The text of the API explains the rest (for example, no credit left).
    const detail = error instanceof Error ? error.message : String(error);
    const safe = detail
      .replaceAll(this.#apiKey, "[key]")
      .replace(/sk-ant-[\w-]+/g, "[key]");
    return `The API refused the request: ${safe}`;
  }
}
