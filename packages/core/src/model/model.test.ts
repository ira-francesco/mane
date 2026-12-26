import { join } from "node:path";
import type { ContextItem } from "@mane/shared";
import { describe, expect, it } from "vitest";
import { StepLog } from "../step-log.js";
import { makeTempDir, removeDir } from "../test-helpers.js";
import { toolDefinitions } from "../tools/index.js";
import { buildRequest, type RequestParams } from "./build-request.js";
import { MAX_TOKENS, MODEL } from "./config.js";
import { FakeModelClient } from "./fake-model-client.js";
import { parseModelResponse } from "./model-client.js";

const params: RequestParams = {
  model: MODEL,
  max_tokens: MAX_TOKENS,
  tools: toolDefinitions,
};

const item = (
  id: string,
  kind: ContextItem["kind"],
  content: unknown,
  extra: Partial<ContextItem> = {},
): ContextItem => ({
  id,
  kind,
  source: id,
  enteredAtStep: null,
  content,
  state: "on",
  ...extra,
});

const toolUse = (id: string, name = "read_file") => ({
  type: "tool_use",
  id,
  name,
  input: { path: `${id}.ts` },
});

const system = item("system", "instruction", "You edit code.");
const question = item("question", "user", "Fix the bug");
const calls = item("calls", "assistant", [
  { type: "text", text: "Let me look." },
  toolUse("t1"),
  toolUse("t2", "search"),
  toolUse("t3", "edit_file"),
  toolUse("t4"),
]);
const results = [
  item("r1", "file", "const a = 1;", { toolUseId: "t1" }),
  item("r2", "search", "No matches.", { toolUseId: "t2" }),
  item("r3", "edit", "Edited a.ts", { toolUseId: "t3" }),
  item("r4", "tool-error", "File not found: t4.ts", { toolUseId: "t4" }),
];
const conversation = [system, question, calls, ...results];

describe("buildRequest", () => {
  it("builds the body of a first request", () => {
    expect(buildRequest([system, question], params)).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: MAX_TOKENS,
      thinking: { type: "disabled" },
      system: [{ type: "text", text: "You edit code." }],
      tools: toolDefinitions,
      messages: [{ role: "user", content: "Fix the bug" }],
    });
    expect(buildRequest([question], params)).not.toHaveProperty("system");
    expect(buildRequest([question], params)).not.toHaveProperty("temperature");
  });

  it("puts all the results of one answer in a single message", () => {
    const { messages } = buildRequest(conversation, params);

    expect(messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
    ]);
    expect(messages[1]?.content).toBe(calls.content);
    expect(messages[2]?.content).toEqual([
      { type: "tool_result", tool_use_id: "t1", content: "const a = 1;" },
      { type: "tool_result", tool_use_id: "t2", content: "No matches." },
      { type: "tool_result", tool_use_id: "t3", content: "Edited a.ts" },
      {
        type: "tool_result",
        tool_use_id: "t4",
        content: "File not found: t4.ts",
        is_error: true,
      },
    ]);
  });

  it("continues with a new turn", () => {
    const answer = item("answer", "assistant", [
      { type: "text", text: "Done." },
    ]);
    const next = item("next", "user", "Thanks, one more thing");

    const { messages } = buildRequest([...conversation, answer, next], params);

    expect(messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
      "user",
    ]);
  });

  it("leaves out an empty answer of the model", () => {
    const empty = item("empty", "assistant", []);
    const { messages } = buildRequest(
      [question, empty, item("next", "user", "Hello?")],
      params,
    );

    expect(messages.map((message) => message.role)).toEqual(["user", "user"]);
  });

  it("does not change its input and always gives the same request", () => {
    const before = JSON.stringify(conversation);

    const first = JSON.stringify(buildRequest(conversation, params));

    expect(JSON.stringify(buildRequest(conversation, params))).toBe(first);
    expect(JSON.stringify(conversation)).toBe(before);
  });

  it.each([
    [
      "a call without result",
      [question, calls, ...results.slice(1)],
      "without a result",
    ],
    ["a result without call", [question, ...results], "unknown tool call"],
    [
      "a result given twice",
      [...conversation, ...results],
      "unknown tool call",
    ],
    ["no user message", [system], "start and end"],
    [
      "a final assistant message",
      [question, item("a", "assistant", [toolUse("x")])],
      "without",
    ],
    [
      "a prefill",
      [question, item("a", "assistant", [{ type: "text", text: "{" }])],
      "end with",
    ],
    [
      "a message switched off",
      [{ ...question, state: "off" as const }],
      "cannot be switched off",
    ],
    [
      "an edited item without its text",
      [{ ...question, state: "edited" as const }],
      "needs a text",
    ],
  ])("refuses %s", (_, items, message) => {
    expect(() => buildRequest(items, params)).toThrow(message);
  });
});

const answer = {
  content: [{ type: "text", text: "Done.", citations: null }],
  stop_reason: "end_turn",
  usage: { input_tokens: 10, output_tokens: 2, service_tier: "standard" },
  id: "msg_1",
};

describe("parseModelResponse", () => {
  it("keeps the response as it arrived, unknown fields included", () => {
    expect(parseModelResponse(answer)).toBe(answer);
  });

  it.each([
    null,
    {},
    { ...answer, usage: undefined },
    { ...answer, stop_reason: null },
    { ...answer, content: [{ type: "tool_use", name: "search", input: {} }] },
    { ...answer, content: [{ type: "thinking", thinking: "" }] },
  ])("rejects a malformed response: %j", (response) => {
    expect(() => parseModelResponse(response)).toThrow();
  });
});

describe("FakeModelClient", () => {
  it("follows its script, then fails", async () => {
    const model = new FakeModelClient([answer]);
    const request = buildRequest([question], params);

    await expect(model.send(request)).resolves.toBe(answer);
    await expect(model.send(request)).rejects.toThrow("no answer left");
    expect(model.requests).toEqual([request, request]);
  });

  it("does not answer a cancelled request", async () => {
    const model = new FakeModelClient([answer]);

    await expect(
      model.send(buildRequest([question], params), AbortSignal.abort()),
    ).rejects.toThrow("abort");
    expect(model.requests).toEqual([]);
  });
});

// Invariant 1: the saved request is identical to the one sent to the model.
describe("saved and sent requests", () => {
  it("rebuilds from the saved items exactly what the model received", async () => {
    const directory = await makeTempDir();
    const log = StepLog.open(join(directory, "steps.db"));
    try {
      const { model: name, ...rest } = params;
      const session = log.createSession({
        folder: directory,
        model: name,
        params: { ...rest },
      });
      const step = log.createStep({
        sessionId: session.id,
        parentId: null,
        items: conversation,
        request: buildRequest(conversation, params),
        filesBefore: "a".repeat(40),
      });
      const model = new FakeModelClient([answer]);
      await model.send(step.request as ReturnType<typeof buildRequest>);

      const saved = log.getStep(step.id);
      const rebuilt = buildRequest(saved?.items ?? [], {
        model: session.model,
        ...(session.params as Omit<RequestParams, "model">),
      });

      expect(JSON.stringify(rebuilt)).toBe(JSON.stringify(model.requests[0]));
      expect(JSON.stringify(saved?.request)).toBe(
        JSON.stringify(model.requests[0]),
      );
    } finally {
      log.close();
      await removeDir(directory);
    }
  });
});
