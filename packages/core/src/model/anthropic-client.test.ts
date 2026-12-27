import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { AnthropicModelClient, ModelError } from "./anthropic-client.js";
import type { MessageRequest } from "./model-client.js";

const KEY = "sk-ant-test-0123456789";

const request: MessageRequest = {
  model: "claude-haiku-5-5",
  max_tokens: 16_000,
  thinking: { type: "disabled" },
  messages: [{ role: "user", content: "è\r\n 😀" }],
};

const answer = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content: [{ type: "text", text: "Done." }],
  stop_reason: "end_turn",
  usage: { input_tokens: 10, output_tokens: 2 },
};

/** A network that answers every request with the same status and body. */
function fakeNetwork(status: number, body: unknown) {
  const calls: { url: string; headers: Headers; body: unknown }[] = [];
  const fetch: typeof globalThis.fetch = (url, init) => {
    calls.push({
      url: url instanceof Request ? url.url : url.toString(),
      headers: new Headers(init?.headers),
      body: init?.body,
    });
    return Promise.resolve(Response.json(body, { status }));
  };
  return { calls, fetch };
}

const client = (fetch: typeof globalThis.fetch) =>
  new AnthropicModelClient(KEY, { fetch, maxRetries: 0 });

describe("AnthropicModelClient", () => {
  // Invariant 1: the saved request is identical to the one sent.
  it("sends exactly the request it was given, to the API", async () => {
    const network = fakeNetwork(200, answer);

    await expect(client(network.fetch).send(request)).resolves.toEqual(answer);

    expect(network.calls).toHaveLength(1);
    expect(network.calls[0]?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(network.calls[0]?.body).toBe(JSON.stringify(request));
    // API version 2026-10-21, used by the SDK, takes the key as a bearer token.
    expect(network.calls[0]?.headers.get("authorization")).toBe(
      `Bearer ${KEY}`,
    );
  });

  it("ignores credentials and addresses from the environment", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://elsewhere.example");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "other-token");
    const network = fakeNetwork(200, answer);

    await client(network.fetch).send(request);
    vi.unstubAllEnvs();

    expect(network.calls[0]?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(network.calls[0]?.headers.get("authorization")).toBe(
      `Bearer ${KEY}`,
    );
  });

  // Invariant 6: the key never shows up in errors or logs.
  it.each([
    [400, "refused"],
    [401, "not valid"],
    [403, "not allowed"],
    [404, "refused"],
    [429, "Too many"],
    [500, "not available"],
    [529, "not available"],
  ])("explains error %i without the key", async (status, message) => {
    const body = {
      type: "error",
      error: { type: "x", message: `bad key ${KEY}` },
    };

    const error: unknown = await client(fakeNetwork(status, body).fetch)
      .send(request)
      .catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(ModelError);
    expect((error as Error).message).toContain(message);
    expect(inspect(error, { depth: 10, showHidden: true })).not.toContain(KEY);
  });

  it("does not show the key when printed", () => {
    const model = client(fakeNetwork(200, answer).fetch);

    expect(inspect(model, { depth: 10, showHidden: true })).not.toContain(KEY);
    expect(JSON.stringify(model)).not.toContain(KEY);
  });

  it("explains a network failure", async () => {
    const broken: typeof fetch = () =>
      Promise.reject(new Error(`no route, key ${KEY}`));

    await expect(client(broken).send(request)).rejects.toThrow(
      "Could not reach",
    );
  });

  it("reports a cancellation", async () => {
    const model = client(fakeNetwork(200, answer).fetch);

    await expect(model.send(request, AbortSignal.abort())).rejects.toThrow(
      "cancelled",
    );
  });

  it("rejects a response that cannot be read", async () => {
    const model = client(fakeNetwork(200, { ...answer, usage: null }).fetch);

    await expect(model.send(request)).rejects.toThrow("could not be read");
  });

  it.each([
    [
      200,
      { data: [], has_more: false, first_id: null, last_id: null },
      "valid",
    ],
    [
      401,
      { type: "error", error: { type: "authentication_error" } },
      "rejected",
    ],
    [403, { type: "error", error: { type: "permission_error" } }, "unknown"],
    [500, {}, "unknown"],
  ])(
    "checks a key without asking for text: %i",
    async (status, body, result) => {
      const network = fakeNetwork(status, body);
      expect(await client(network.fetch).checkKey()).toBe(result);
      expect(network.calls).toHaveLength(1);
      expect(network.calls[0]?.url).toBe(
        "https://api.anthropic.com/v1/models?limit=1",
      );
    },
  );

  it("cannot say if a key is valid without the network", async () => {
    const offline = () => Promise.reject(new TypeError("fetch failed"));
    expect(await client(offline).checkKey()).toBe("unknown");
  });

  it("requires a key", () => {
    expect(() => new AnthropicModelClient("  ")).toThrow("missing");
  });
});
