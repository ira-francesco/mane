import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { messagesKey } from "./model/fake-model-client.js";
import type { MessageRequest, ModelClient } from "./model/model-client.js";
import { parseModelResponse } from "./model/model-client.js";
import { recordTest, savedExampleSchema, TEST_LIMITS } from "./record-test.js";
import { makeTempDir } from "./test-helpers.js";

const saved = savedExampleSchema.parse(
  JSON.parse(
    await readFile(
      join(import.meta.dirname, "../../../recordings/invoices.json"),
      "utf8",
    ),
  ),
);
const usage = { input_tokens: 1000, output_tokens: 100 };

/** Makes the mistake only if it sees the old service. */
function model(fail = false): ModelClient & { requests: MessageRequest[] } {
  const requests: MessageRequest[] = [];
  return {
    requests,
    send(request) {
      requests.push(request);
      if (fail && requests.length > 2) {
        return Promise.reject(new Error("The network is down"));
      }
      const wrong = JSON.stringify(request).includes("OrdersService");
      return Promise.resolve(
        parseModelResponse({
          content: [
            {
              type: "tool_use",
              id: `call-${String(requests.length)}`,
              name: "edit_file",
              input: {
                path: "a.ts",
                old_text: "",
                new_text: wrong ? "return null;" : "throw error;",
              },
            },
          ],
          stop_reason: "tool_use",
          usage,
        }),
      );
    },
  };
}

describe("recordTest", { timeout: 30_000 }, () => {
  it("only tells what it would take, without a model", async () => {
    const { plan, recording } = await recordTest(
      null,
      await makeTempDir(),
      saved,
    );
    expect(recording).toBeNull();
    expect(plan.requests).toBe(40);
    expect(plan.costUsd).toBeGreaterThan(0);
    // Otherwise the test would be refused once it is paid for.
    expect(plan.costUsd).toBeLessThan(TEST_LIMITS.sessionUsd * 0.9);
  });

  it("asks from the step with the mistake, with and without the item", async () => {
    const asked = model();
    const { recording } = await recordTest(asked, await makeTempDir(), saved);

    expect(recording?.problem).toBe("");
    expect(recording?.result?.verdict).toBe("probable-cause");
    expect(recording?.answers).toHaveLength(10);
    // Two requests in all, each asked five times.
    const keys = asked.requests.map((request) => messagesKey(request));
    expect(new Set(keys).size).toBe(2);
    expect(recording?.answers.map(({ request }) => request).sort()).toEqual(
      keys.sort(),
    );
    expect(recording?.costUsd).toBeGreaterThan(0);
  });

  it("gives what was paid for when it stops", async () => {
    const { recording } = await recordTest(
      model(true),
      await makeTempDir(),
      saved,
    );
    expect(recording).toMatchObject({
      result: null,
      problem: "The network is down",
    });
    expect(recording?.answers).toHaveLength(2);
  });
});
