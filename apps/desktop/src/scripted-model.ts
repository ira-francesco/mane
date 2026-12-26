// A model that follows a script, to try the real app without the network and
// without costs. Only used when the app runs from the source code.
import { readFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import { FakeModelClient, type ModelClient } from "@mane/core";
import * as z from "zod";

const scriptSchema = z.strictObject({
  /** Wait before every answer, so the steps can be seen one by one. */
  delayMs: z.int().nonnegative(),
  responses: z.array(z.unknown()),
});

export async function loadScriptedModel(file: string): Promise<ModelClient> {
  const script = scriptSchema.parse(JSON.parse(await readFile(file, "utf8")));
  const fake = new FakeModelClient(script.responses);
  return {
    async send(request, signal) {
      await setTimeout(script.delayMs, undefined, signal ? { signal } : {});
      return fake.send(request, signal);
    },
  };
}
