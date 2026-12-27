// A model that follows a script, to try the real app without the network and
// without costs. Only used when the app runs from the source code.
import { readFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import {
  FakeModelClient,
  messagesKey,
  parseModelResponse,
  type ModelClient,
} from "@mane/core";
import * as z from "zod";

const scriptSchema = z.strictObject({
  /** Wait before every answer, so the steps can be seen one by one. */
  delayMs: z.int().nonnegative(),
  /** Given in this order. */
  responses: z.array(z.unknown()),
  /** Once those are over, each for its own request (see `messagesKey`). */
  answers: z
    .array(z.looseObject({ request: z.string(), response: z.unknown() }))
    .default([]),
});

export async function loadScriptedModel(file: string): Promise<ModelClient> {
  const script = scriptSchema.parse(JSON.parse(await readFile(file, "utf8")));
  const fake = new FakeModelClient(script.responses);
  const { answers } = script;
  let left = script.responses.length;
  return {
    async send(request, signal) {
      await setTimeout(script.delayMs, undefined, signal ? { signal } : {});
      if (left > 0 || answers.length === 0) {
        left--;
        return fake.send(request, signal);
      }
      const key = messagesKey(request);
      const index = answers.findIndex((answer) => answer.request === key);
      const [answer] = index < 0 ? [] : answers.splice(index, 1);
      if (!answer) throw new Error("The script has no answer to this request");
      return parseModelResponse(answer.response);
    },
  };
}
