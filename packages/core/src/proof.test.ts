import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { outcomeOf } from "./comparison.js";
import type { MessageRequest, ModelClient } from "./model/model-client.js";
import { parseModelResponse } from "./model/model-client.js";
import { PROOF_CASES, type ProofCase } from "./proof-cases.js";
import {
  estimateProof,
  PROOF_LIMIT_USD,
  proofReport,
  runProof,
} from "./proof.js";
import { makeTempDir, removeDir } from "./test-helpers.js";

const PHASE_0 = join(import.meta.dirname, "../../../prova");
const { prove: saved } = z
  .object({
    prove: z.array(
      z.object({
        caso: z.string(),
        condizione: z.string(),
        numero: z.number(),
        errore: z.boolean(),
        codice: z.string(),
      }),
    ),
  })
  .parse(JSON.parse(await readFile(join(PHASE_0, "risultati.json"), "utf8")));

const usage = { input_tokens: 1500, output_tokens: 300 };
const writes = (code: string) =>
  parseModelResponse({
    content: [
      {
        type: "tool_use",
        id: "toolu_write",
        name: "edit_file",
        input: { path: "src/new.ts", old_text: "", new_text: code },
      },
    ],
    stop_reason: "tool_use",
    usage,
  });
const looks = parseModelResponse({
  content: [
    {
      type: "tool_use",
      id: "toolu_look",
      name: "search",
      input: { query: "e" },
    },
  ],
  stop_reason: "tool_use",
  usage,
});
const says = (text: string) =>
  parseModelResponse({
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    usage,
  });

const contentOf = (one: ProofCase, source: string): string => {
  const text = one.files[source] ?? one.instructions[source];
  if (text === undefined) throw new Error(`${one.id} has no ${source}`);
  return text;
};
const holds = (request: MessageRequest, text: string): boolean =>
  JSON.stringify(request).includes(JSON.stringify(text).slice(1, -1));

/** Which case a request is about, and what was taken away from it. */
function read(request: MessageRequest) {
  const one = PROOF_CASES.find(({ message }) => holds(request, message));
  if (!one) throw new Error("A request of no case");
  const condition = !holds(request, contentOf(one, one.culprit))
    ? "senza-colpevole"
    : !holds(request, contentOf(one, one.harmless))
      ? "senza-innocuo"
      : "completo";
  return { one, condition };
}

/** Answers what the real model answered in phase 0 to the same question. */
class Replay implements ModelClient {
  readonly asked: string[] = [];
  readonly #seen = new Map<string, number>();
  readonly #looksFirst: boolean;

  /** With `looksFirst`, it searches when the culprit is off, then it writes. */
  constructor(looksFirst = false) {
    this.#looksFirst = looksFirst;
  }

  send(request: MessageRequest) {
    const { one, condition } = read(request);
    if (
      this.#looksFirst &&
      condition === "senza-colpevole" &&
      !JSON.stringify(request).includes("toolu_look")
    ) {
      this.asked.push("search");
      return Promise.resolve(looks);
    }
    const key = `${one.id} ${condition}`;
    this.asked.push(key);
    const answers = saved.filter(
      ({ caso, condizione }) => caso === one.id && condizione === condition,
    );
    const index = this.#seen.get(key) ?? 0;
    this.#seen.set(key, index + 1);
    const answer = answers[index % answers.length];
    if (!answer) throw new Error(`No answer was saved for ${key}`);
    return Promise.resolve(writes(answer.codice));
  }
}

const silent = () => undefined;
let base: string;
beforeEach(async () => {
  base = await makeTempDir();
});
afterEach(async () => {
  await removeDir(base);
});

describe("the cases", () => {
  it("are those of phase 0, word for word", async () => {
    const script = (await readFile(join(PHASE_0, "prova-contesto.ts"), "utf8"))
      .replaceAll("\r\n", "\n")
      .replaceAll("\\`", "`")
      .replaceAll("\\${", "${");
    expect(PROOF_CASES).toHaveLength(5);
    for (const { id, message, files, instructions } of PROOF_CASES) {
      expect(script).toContain(`id: '${id}'`);
      expect(script).toContain(message.split("\n")[0]);
      for (const text of [
        ...Object.values(files),
        ...Object.values(instructions),
      ]) {
        expect(script).toContain(text);
      }
    }
  });

  it("have rules that agree with phase 0 on every saved answer", () => {
    expect(saved).toHaveLength(75);
    const wrong = saved.filter(({ caso, codice, errore }) => {
      const text = PROOF_CASES.find(({ id }) => id === caso)?.ruleText ?? "";
      const rule = { text, mistakeIf: "present" as const };
      return (outcomeOf(writes(codice), rule) === "mistake") !== errore;
    });
    expect(wrong).toEqual([]);
  });
});

describe("runProof", { timeout: 60_000 }, () => {
  it("gives the results of phase 0 with the answers of phase 0", async () => {
    const model = new Replay();

    const result = await runProof(model, base, silent);

    expect(result.cases.map(({ id, outcome }) => [id, outcome])).toEqual([
      ["stato-rxjs", "false-alarm"],
      ["arrotondamento", "found"],
      ["endpoint-vecchio", "found"],
      ["errore-nascosto", "found"],
      ["ruolo-admin", "found"],
    ]);
    expect(result.found).toBe(4);
    expect(result.requests).toBe(model.asked.length);
    // The first answer is asked with everything; what is scripted is not paid.
    expect(model.asked[0]).toBe("stato-rxjs completo");
    expect(result.costUsd).toBeCloseTo(
      (result.requests * (1500 * 0.1 + 300 * 0.5)) / 1_000_000,
      10,
    );
    // Within what is said before starting.
    expect(result.requests).toBeLessThanOrEqual(estimateProof().requests);

    const report = proofReport(result);
    expect(report).toContain("Colpevole trovato in 4 casi su 5.** Soglia ragg");
    expect(report).toContain(
      "| errore-nascosto | nasconde l'errore restituendo null nel catch | 5 su 5 | 0 su 5 |",
    );
  });

  it("finds the same if the model searches before it writes", async () => {
    const model = new Replay(true);

    const result = await runProof(model, base, silent);

    expect(result.cases.map(({ outcome }) => outcome)).toEqual([
      "false-alarm",
      "found",
      "found",
      "found",
      "found",
    ]);
    // Once for each repetition without the culprit.
    expect(model.asked.filter((one) => one === "search")).toHaveLength(25);
  });

  it("does not test what has no mistake or no code", async () => {
    const cases = PROOF_CASES.slice(0, 2);
    let requests = 0;
    const model: ModelClient = {
      send(request) {
        requests++;
        return Promise.resolve(
          read(request).one === cases[0]
            ? writes("const users = signal([]);")
            : says("Which file?"),
        );
      },
    };

    const result = await runProof(model, base, silent, cases);

    expect(result.cases.map(({ outcome }) => outcome)).toEqual([
      "no-mistake",
      "no-code",
    ]);
    expect(requests).toBe(2);
    expect(result.found).toBe(0);
  });

  it("stops at the first failure and does not call it a result", async () => {
    const replay = new Replay();
    const model: ModelClient = {
      send(request) {
        return replay.asked.length < 4
          ? replay.send(request)
          : Promise.reject(new Error("No credit left"));
      },
    };

    const result = await runProof(model, base, silent);

    expect(result.cases).toMatchObject([
      { outcome: "stopped", problem: "No credit left" },
    ]);
    expect(proofReport(result)).toContain("non vale come esito: No credit");
  });

  it("does not go on past the spending limit", async () => {
    const replay = new Replay();
    const model: ModelClient = {
      async send(request) {
        const response = await replay.send(request);
        // Three cents each.
        return {
          ...response,
          usage: { input_tokens: 60_000, output_tokens: 48_000 },
        };
      },
    };

    const result = await runProof(model, base, silent);

    expect(result.cases).toMatchObject([{ outcome: "stopped" }]);
    expect(result.requests).toBe(1);
    expect(result.costUsd).toBeLessThan(PROOF_LIMIT_USD);
  });
});
