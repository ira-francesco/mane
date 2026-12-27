import type { ContextItem } from "@mane/shared";
import { describe, expect, it } from "vitest";
import {
  judge,
  outcomeOf,
  runComparison,
  type ComparisonOptions,
  type Counts,
  type MistakeRule,
  type Trial,
} from "./comparison.js";
import { buildRequest, type RequestParams } from "./model/build-request.js";
import {
  parseModelResponse,
  type MessageRequest,
  type ModelClient,
} from "./model/model-client.js";

const usage = { input_tokens: 100, output_tokens: 10 };
const edit = (new_text: string) => ({
  type: "tool_use",
  id: "e",
  name: "edit_file",
  input: { path: "a.ts", old_text: "", new_text },
});
const asks = (...content: unknown[]) =>
  parseModelResponse({ content, stop_reason: "tool_use", usage });
const says = (text: string) =>
  parseModelResponse({
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage,
  });

const WRONG = asks(edit("try {}\ncatch {\n    return null;\n}"));
const RIGHT = asks(edit("throw new Error();"));
const NO_CODE = asks({
  type: "tool_use",
  id: "r",
  name: "read_file",
  input: { path: "old.ts" },
});
const rule: MistakeRule = { text: "return null;", mistakeIf: "present" };

const item = (
  id: string,
  kind: ContextItem["kind"],
  content: unknown,
  rest: Partial<ContextItem> = {},
): ContextItem => ({
  id,
  kind,
  source: id,
  enteredAtStep: "s1",
  content,
  state: "on",
  ...rest,
});
const items = [
  item("rules", "instruction", "Be brief."),
  item("message", "user", "Write it."),
  item("model", "assistant", [
    { type: "tool_use", id: "t1", name: "read_file", input: { path: "old" } },
  ]),
  item("old", "file", "return null;", { toolUseId: "t1" }),
];
const params: RequestParams = { model: "m", max_tokens: 100, tools: [] };
const step: ComparisonOptions["step"] = {
  items,
  request: buildRequest(items, params),
  status: "done",
};

/** Answers one list with the file and the other without it. */
class TwoSidedModel implements ModelClient {
  readonly requests: MessageRequest[] = [];
  busy = 0;
  mostBusy = 0;
  constructor(
    private readonly on: unknown[],
    private readonly off: unknown[],
  ) {}
  async send(request: MessageRequest, signal?: AbortSignal) {
    this.requests.push(structuredClone(request));
    this.mostBusy = Math.max(this.mostBusy, ++this.busy);
    await new Promise((done) => setTimeout(done, 1));
    this.busy--;
    signal?.throwIfAborted();
    const withFile = JSON.stringify(request) === JSON.stringify(step.request);
    const answer = (withFile ? this.on : this.off).shift();
    if (answer instanceof Error) throw answer;
    return parseModelResponse(answer);
  }
}
const times = (count: number, answer: unknown): unknown[] =>
  Array.from({ length: count }, () => answer);
const compare = (model: ModelClient, more: Partial<ComparisonOptions> = {}) =>
  runComparison({ step, itemId: "old", rule, model, ...more });

describe("outcomeOf", () => {
  it("looks at the code, whatever its spaces", () => {
    expect(outcomeOf(WRONG, { ...rule, text: "catch { return  null;" })).toBe(
      "mistake",
    );
    expect(outcomeOf(RIGHT, rule)).toBe("no-mistake");
  });

  it("can look for a text that is missing", () => {
    const missing: MistakeRule = { text: "throw", mistakeIf: "missing" };
    expect(outcomeOf(WRONG, missing)).toBe("mistake");
    expect(outcomeOf(RIGHT, missing)).toBe("no-mistake");
  });

  it("looks at every edit of the answer", () => {
    const two = asks(edit("a"), edit("return null;"));
    expect(outcomeOf(two, rule)).toBe("mistake");
  });

  it.each([
    ["only words, even with the text in them", says("I return null;")],
    ["another tool", NO_CODE],
    ["an edit with no code", asks({ ...edit(""), input: {} })],
    ["an answer cut off", { ...WRONG, stop_reason: "max_tokens" }],
  ])("cannot use %s", (_name, response) => {
    expect(outcomeOf(response, rule)).toBe("unusable");
    // Nor can it pass for a text that is missing.
    expect(outcomeOf(response, { text: "x", mistakeIf: "missing" })).toBe(
      "unusable",
    );
  });

  it("refuses a rule without a text", () => {
    expect(() => outcomeOf(WRONG, { ...rule, text: " \n" })).toThrow("no text");
  });
});

describe("judge", () => {
  const of = (mistake: number, good: number, unusable = 0): Counts => ({
    mistake,
    "no-mistake": good,
    unusable,
  });
  it.each([
    [of(5, 0), of(0, 5), "probable-cause"],
    [of(5, 0), of(1, 4), "probable-cause"],
    [of(4, 1), of(0, 5), "probable-cause"],
    [of(5, 0), of(2, 3), "inconclusive"],
    [of(4, 1), of(1, 4), "inconclusive"],
    [of(5, 0), of(5, 0), "inconclusive"],
    [of(1, 4), of(0, 0), "not-repeated"],
    // The mistake appears more without the item: it is not its cause.
    [of(0, 5), of(5, 0), "not-repeated"],
    // Without code nobody knows whether the mistake went away.
    [of(5, 0), of(0, 3, 2), "inconclusive"],
    [of(3, 0, 2), of(0, 5), "inconclusive"],
    // Not all the answers.
    [of(5, 0), of(0, 4), "inconclusive"],
  ])("%o and %o: %s", (on, off, verdict) => {
    expect(judge({ with: on, without: off })).toBe(verdict);
  });
});

describe("runComparison", () => {
  it("finds a probable cause", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, RIGHT));
    const trials: Trial[] = [];
    const result = await compare(model, { onTrial: (t) => trials.push(t) });
    expect(result).toEqual({
      counts: {
        with: { mistake: 5, "no-mistake": 0, unusable: 0 },
        without: { mistake: 0, "no-mistake": 5, unusable: 0 },
      },
      verdict: "probable-cause",
    });
    expect(model.mostBusy).toBe(3);
    // First all those with the item, exactly as the step had sent them.
    expect(trials.map(({ group }) => group)).toEqual([
      ...times(5, "with"),
      ...times(5, "without"),
    ]);
    expect(model.requests).toEqual(trials.map(({ request }) => request));
    expect(JSON.stringify(model.requests[0])).toBe(
      JSON.stringify(step.request),
    );
    // Only the file is different.
    const off = JSON.stringify(model.requests[9]);
    expect(off).not.toContain("return null;");
    expect(off).toContain("Write it.");
  });

  it("does not ask without the item if the mistake does not come back", async () => {
    const model = new TwoSidedModel(times(5, RIGHT), []);
    const { counts, verdict } = await compare(model);
    expect(verdict).toBe("not-repeated");
    expect(counts.without).toEqual({
      mistake: 0,
      "no-mistake": 0,
      unusable: 0,
    });
    // Those already sent are waited for, and no other starts.
    expect(model.requests.length).toBeLessThan(5);
  });

  it("stops when the mistake stays without the item", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, WRONG));
    const { verdict } = await compare(model);
    expect(verdict).toBe("inconclusive");
    expect(model.requests.length).toBeLessThan(10);
  });

  it("does not take a missing answer for a mistake that went away", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, NO_CODE));
    expect((await compare(model)).verdict).toBe("inconclusive");
  });

  it("stops at the first request that fails, and says why", async () => {
    const model = new TwoSidedModel(
      [WRONG, new Error("Too many requests."), ...times(5, WRONG)],
      [],
    );
    await expect(compare(model)).rejects.toThrow("Too many requests.");
    const sent = model.requests.length;
    expect(sent).toBeLessThan(5);
    await new Promise((done) => setTimeout(done, 20));
    expect(model.requests.length).toBe(sent);
    expect(model.busy).toBe(0);
  });

  it("can be cancelled", async () => {
    const model = new TwoSidedModel(times(5, WRONG), times(5, RIGHT));
    const stop = new AbortController();
    const run = compare(model, {
      signal: stop.signal,
      onTrial: () => {
        stop.abort();
      },
    });
    await expect(run).rejects.toThrow(/abort/i);
    expect(model.requests.length).toBeLessThan(5);
  });

  it("refuses what cannot be compared, before asking anything", async () => {
    const model = new TwoSidedModel([], []);
    await expect(compare(model, { itemId: "none" })).rejects.toThrow("Unknown");
    // The message of the user can be edited, not switched off.
    await expect(compare(model, { itemId: "message" })).rejects.toThrow();
    await expect(
      compare(model, { rule: { ...rule, text: " " } }),
    ).rejects.toThrow("no text");
    await expect(
      compare(model, { step: { ...step, status: "failed" } }),
    ).rejects.toThrow("did not succeed");
    const off = items.map((one) =>
      one.id === "old" ? { ...one, state: "off" as const } : one,
    );
    await expect(
      compare(model, { step: { ...step, items: off } }),
    ).rejects.toThrow("already off");
    expect(model.requests).toEqual([]);
  });
});
