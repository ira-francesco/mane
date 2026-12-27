import { describe, expect, it } from "vitest";
import { FakeModelClient } from "./model/fake-model-client.js";
import { CULPRIT, recordExample, WRITTEN } from "./record.js";
import { makeTempDir } from "./test-helpers.js";

const usage = { input_tokens: 1000, output_tokens: 100 };
const use = (id: string, name: string, input: object) => ({
  content: [{ type: "tool_use", id, name, input }],
  stop_reason: "tool_use",
  usage,
});
const write = (id: string, text: string) =>
  use(id, "edit_file", { path: WRITTEN, old_text: "", new_text: text });
const read = use("read", "read_file", { path: CULPRIT });
const done = {
  content: [{ type: "text", text: "Done." }],
  stop_reason: "end_turn",
  usage,
};

const WRONG = "try { load(); } catch (e) { log(`${e}`); return null; }\n";
const RIGHT = "load();\n";
const silent = () => undefined;

describe("recordExample", { timeout: 30_000 }, () => {
  it("records both branches, the second without the old service", async () => {
    const responses = [
      read,
      write("wrong", WRONG),
      done,
      write("right", RIGHT),
      done,
    ];
    const model = new FakeModelClient(responses);

    const { answers, problem, services } = await recordExample(
      model,
      await makeTempDir(),
      silent,
    );

    expect(problem).toBeNull();
    expect(services).toEqual([WRONG, RIGHT]);
    expect(answers.responses).toEqual(responses);
    expect(answers.restart).toEqual({ step: 2, without: CULPRIT });
    expect(JSON.stringify(model.requests[1])).toContain("OrdersService");
    expect(JSON.stringify(model.requests[3])).not.toContain("OrdersService");
  });

  it("says so when the model does not make the mistake", async () => {
    const responses = [read, write("right", RIGHT), done];

    const { answers, problem } = await recordExample(
      new FakeModelClient(responses),
      await makeTempDir(),
      silent,
    );

    expect(problem).toBe("the old service was not copied");
    expect(answers.responses).toEqual(responses);
  });
});
