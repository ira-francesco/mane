import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRequest, messagesKey } from "@mane/core";
import type { ContextItem } from "@mane/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadScriptedModel } from "./scripted-model.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mane-script-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const ask = (content: string) => {
  const message: ContextItem = {
    id: "1",
    kind: "user",
    source: "message",
    enteredAtStep: null,
    content,
    state: "on",
  };
  return buildRequest([message], { model: "test", max_tokens: 10, tools: [] });
};
const says = (text: string) => ({
  content: [{ type: "text", text }],
  stop_reason: "end_turn",
  usage: { input_tokens: 1, output_tokens: 1 },
});
const answer = (question: string, text: string) => ({
  request: messagesKey(ask(question)),
  response: says(text),
});

it("follows the script, then answers each request with its own", async () => {
  const file = join(dir, "script.json");
  await writeFile(
    file,
    JSON.stringify({
      delayMs: 0,
      responses: [says("first")],
      answers: [answer("a", "a1"), answer("b", "b1"), answer("a", "a2")],
    }),
  );
  const model = await loadScriptedModel(file);
  const texts = [];
  for (const question of ["a", "b", "a", "a"]) {
    const { content } = await model.send(ask(question));
    texts.push(content[0]);
  }
  expect(texts).toMatchObject(
    ["first", "b1", "a1", "a2"].map((text) => ({ text })),
  );
  await expect(model.send(ask("a"))).rejects.toThrow("no answer");
});
