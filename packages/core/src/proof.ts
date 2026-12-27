// The comparison of the app on the five cases of phase 0. `proof-main.ts` runs
// it with the real model, which costs money; the test plays the answers saved
// in phase 0.
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ContextItem, Group, Step, Verdict } from "@mane/shared";
import { createAgentSession, restartTurn } from "./agent/run-turn.js";
import { SYSTEM_PROMPT } from "./agent/system-prompt.js";
import {
  MOST_REQUESTS,
  outcomeOf,
  REQUESTS_EACH,
  runComparison,
  wroteCode,
  type Counts,
} from "./comparison.js";
import { buildRequest, type RequestParams } from "./model/build-request.js";
import { MODEL, PRICES } from "./model/config.js";
import {
  parseModelResponse,
  type ModelClient,
  type ModelResponse,
} from "./model/model-client.js";
import { PROOF_CASES, type ProofCase } from "./proof-cases.js";
import { SnapshotRepository } from "./snapshot-repo.js";
import { StepLog } from "./step-log.js";

/** For all the cases together. Only the answers on their way can go over it. */
export const PROOF_LIMIT_USD = 0.1;
/** How many cases must succeed, as in phase 0. */
export const LEAST_FOUND = 4;
/** One step reads the files and is not paid for, the last one says goodbye. */
const MAX_PROOF_STEPS = 6;
/** Longer than any answer of phase 0. */
const EXPECTED_OUTPUT_TOKENS = 700;

export type CaseOutcome =
  | "found"
  /** The item that should not matter looks like a cause too. */
  | "false-alarm"
  /** The culprit was tested and is not the probable cause. */
  | "not-found"
  /** The first answer was right, so there is nothing to test. */
  | "no-mistake"
  | "no-code"
  /** Something failed: it says nothing about the idea. */
  | "stopped";

export interface ItemResult {
  verdict: Verdict;
  counts: Record<Group, Counts>;
}

export interface CaseResult {
  id: string;
  mistake: string;
  outcome: CaseOutcome;
  /** Why it stopped; empty otherwise. */
  problem: string;
  culprit: ItemResult | null;
  /** Tested only once the culprit is found. */
  harmless: ItemResult | null;
  /** Every answer that was looked at, to be read by a person. */
  answers: { title: string; code: string }[];
}

export interface ProofResult {
  cases: CaseResult[];
  found: number;
  requests: number;
  costUsd: number;
}

const item = (
  kind: ContextItem["kind"],
  source: string,
  content: string,
): ContextItem => ({
  id: randomUUID(),
  kind,
  source,
  enteredAtStep: null,
  content,
  state: "on",
});

/** What the agent has before its first step. */
const firstItems = ({ instructions, message }: ProofCase): ContextItem[] => [
  item("instruction", "system-prompt", SYSTEM_PROMPT),
  ...Object.entries(instructions).map(([name, text]) =>
    item("instruction", name, text),
  ),
  item("user", "message", message),
];

const free = { input_tokens: 0, output_tokens: 0 };

/**
 * Reads every file of the case before the model is asked anything, as in phase
 * 0, and says goodbye once the code is written. The rest is up to the model.
 */
function guided(model: ModelClient, paths: string[]): ModelClient {
  let hasRead = false;
  let hasWritten = false;
  return {
    async send(request, signal) {
      if (!hasRead) {
        hasRead = true;
        return {
          content: paths.map((path, index) => ({
            type: "tool_use" as const,
            id: `toolu_read_${String(index)}`,
            name: "read_file",
            input: { path },
          })),
          stop_reason: "tool_use",
          usage: free,
        };
      }
      if (hasWritten) {
        return {
          content: [{ type: "text", text: "Done." }],
          stop_reason: "end_turn",
          usage: free,
        };
      }
      const response = await model.send(request, signal);
      hasWritten = wroteCode({ status: "done", response });
      return response;
    },
  };
}

/** What an answer did, as text. */
function shown(response: ModelResponse): string {
  return response.content
    .map((block) => {
      if (block.type === "text") return block.text;
      const input = block.input as { new_text?: unknown } | null;
      return typeof input?.new_text === "string"
        ? input.new_text
        : `${block.name} ${JSON.stringify(block.input)}`;
    })
    .join("\n\n");
}

/** About the most it can cost, without sending anything. */
export function estimateProof(cases: readonly ProofCase[] = PROOF_CASES): {
  requests: number;
  costUsd: number;
} {
  const price = PRICES[MODEL];
  if (!price) throw new Error("No price is known for the model");
  const log = StepLog.open(":memory:");
  try {
    const { params } = createAgentSession(log, "proof");
    // The first answer may take a few steps; then two items, twice each.
    const perCase = MAX_PROOF_STEPS - 1 + MOST_REQUESTS * 2;
    const costUsd = cases.reduce((sum, one) => {
      const request = buildRequest(firstItems(one), {
        ...params,
        model: MODEL,
      } as RequestParams);
      const text = JSON.stringify([request, one.files]);
      // Three characters for each token is more than it takes.
      const input = (text.length / 3) * price.base.input;
      const output = EXPECTED_OUTPUT_TOKENS * price.base.output;
      return sum + (perCase * (input + output)) / 1_000_000;
    }, 0);
    return { requests: perCase * cases.length, costUsd };
  } finally {
    log.close();
  }
}

async function runCase(
  one: ProofCase,
  model: ModelClient,
  base: string,
  log: StepLog,
  print: (line: string) => void,
): Promise<CaseResult> {
  const { id, mistake } = one;
  const rule = { text: one.ruleText, mistakeIf: "present" as const };
  const limits = { sessionUsd: PROOF_LIMIT_USD, monthUsd: PROOF_LIMIT_USD };
  const result: CaseResult = {
    id,
    mistake,
    outcome: "stopped",
    problem: "",
    culprit: null,
    harmless: null,
    answers: [],
  };

  const test = async (
    step: Step,
    source: string,
    snapshots: SnapshotRepository,
  ): Promise<ItemResult> => {
    const found = step.items.find(
      (entry) =>
        entry.source === source &&
        (entry.kind === "file" || entry.kind === "instruction"),
    );
    if (!found) throw new Error(`Not given to the model: ${source}`);
    const { counts, verdict } = await runComparison({
      log,
      sessionId: step.sessionId,
      stepId: step.id,
      itemId: found.id,
      rule,
      model,
      limits,
      filesAt: async (snapshot) => {
        const folder = join(base, id, `files-${randomUUID()}`);
        await snapshots.extract(snapshot, folder);
        return folder;
      },
      onTrial: ({ group, outcome, response }) => {
        result.answers.push({
          title: `${group} ${source}: ${outcome}`,
          code: shown(parseModelResponse(response)),
        });
      },
    });
    print(
      `  ${source}: ${verdict}, mistakes ${String(counts.with.mistake)} with, ${String(counts.without.mistake)} without; no code ${String(counts.with.unusable)} and ${String(counts.without.unusable)}`,
    );
    return { counts, verdict };
  };

  print(`\n${id}: ${mistake}`);
  try {
    const workTree = join(base, id, "project");
    for (const [path, content] of Object.entries(one.files)) {
      await mkdir(dirname(join(workTree, path)), { recursive: true });
      await writeFile(join(workTree, path), content);
    }
    const snapshots = await SnapshotRepository.open({
      dataDir: join(base, id, "data"),
      workTree,
    });
    const { id: sessionId, params } = createAgentSession(log, workTree);
    // The app has no instructions of the project yet. A step that was never
    // sent holds those of the case, and the turn starts again from there.
    const items = firstItems(one);
    const start = log.createStep({
      sessionId,
      parentId: null,
      items,
      request: buildRequest(items, {
        ...params,
        model: MODEL,
      } as RequestParams),
      filesBefore: await snapshots.save(),
    });
    log.completeStep(start.id, {
      status: "failed",
      response: null,
      usage: null,
      newItems: [],
      filesAfter: null,
      edits: [],
    });
    const turn = await restartTurn({
      sessionId,
      stepId: start.id,
      changes: [],
      log,
      snapshots,
      model: guided(model, Object.keys(one.files)),
      workTree,
      limits,
      maxSteps: MAX_PROOF_STEPS,
    });
    const step = log.listSteps(sessionId).find((entry) => wroteCode(entry));
    if (!step) {
      if (turn.status !== "done" && turn.status !== "step-limit") {
        throw new Error(turn.message);
      }
      print("  The first answer has no code");
      return { ...result, outcome: "no-code" };
    }
    const response = parseModelResponse(step.response);
    const outcome = outcomeOf(response, rule);
    result.answers.push({
      title: `first answer: ${outcome}`,
      code: shown(response),
    });
    if (outcome !== "mistake") {
      print("  The first answer does not have the mistake");
      return { ...result, outcome: "no-mistake" };
    }
    result.culprit = await test(step, one.culprit, snapshots);
    if (result.culprit.verdict !== "probable-cause") {
      return { ...result, outcome: "not-found" };
    }
    result.harmless = await test(step, one.harmless, snapshots);
    return {
      ...result,
      outcome:
        result.harmless.verdict === "probable-cause" ? "false-alarm" : "found",
    };
  } catch (error) {
    const problem = error instanceof Error ? error.message : String(error);
    print(`  Stopped: ${problem}`);
    return { ...result, problem };
  }
}

/**
 * Tries each case once, in `base`, an empty folder. It ends at the first
 * failure: the next request would most likely fail too.
 */
export async function runProof(
  model: ModelClient,
  base: string,
  print: (line: string) => void,
  cases: readonly ProofCase[] = PROOF_CASES,
): Promise<ProofResult> {
  let requests = 0;
  const counted: ModelClient = {
    send(request, signal) {
      requests++;
      return model.send(request, signal);
    },
  };
  const log = StepLog.open(join(base, "steps.db"));
  try {
    const results: CaseResult[] = [];
    for (const one of cases) {
      const result = await runCase(one, counted, base, log, print);
      results.push(result);
      if (result.outcome === "stopped") break;
    }
    return {
      cases: results,
      found: results.filter(({ outcome }) => outcome === "found").length,
      requests,
      costUsd: log.totalCost({ since: new Date(0) }),
    };
  } finally {
    log.close();
  }
}

const OUTCOMES: Record<CaseOutcome, string> = {
  found: "colpevole trovato",
  "false-alarm": "falso allarme sull'innocuo",
  "not-found": "colpevole non emerso",
  "no-mistake": "la prima risposta non ha l'errore",
  "no-code": "la prima risposta non ha codice",
  stopped: "interrotto",
};

const total = (counts: Counts): number =>
  counts.mistake + counts["no-mistake"] + counts.unusable;

function cell(result: ItemResult | null, group: Group): string {
  if (!result) return "–";
  const counts = result.counts[group];
  const { mistake, unusable } = counts;
  if (total(counts) === 0) return "non chiesto";
  const left = unusable > 0 ? ` (${String(unusable)} senza codice)` : "";
  return `${String(mistake)} su ${String(total(counts))}${left}`;
}

/** In Italian, like the results of phase 0 it goes next to. */
export function proofReport({
  cases,
  found,
  requests,
  costUsd,
}: ProofResult): string {
  const stopped = cases.find(({ outcome }) => outcome === "stopped");
  const conclusion = stopped
    ? `Prova interrotta, non vale come esito: ${stopped.problem}`
    : found >= LEAST_FOUND
      ? "Soglia raggiunta."
      : "Soglia non raggiunta.";
  const lines = [
    "# Risultati del confronto dell'app, seconda prova",
    "",
    `Ogni ripetizione prosegue fino al codice, con al massimo ${String(REQUESTS_EACH)} richieste. Nella prima prova (\`risultati-confronto.md\`, 2 casi su 5) la richiesta era una sola. La correzione nasce da questi stessi casi: un buon esito vale meno che su casi mai visti.`,
    "",
    `Modello: ${MODEL}. Richieste: ${String(requests)}. Spesa: ${costUsd.toFixed(4)} $. Un solo tentativo per caso.`,
    "",
    `**Colpevole trovato in ${String(found)} casi su ${String(PROOF_CASES.length)}.** ${conclusion}`,
    "",
    "I numeri dicono quante volte compare l'errore. Il confronto si ferma appena l'esito è deciso, quindi i gruppi possono avere meno di 5 risposte.",
    "",
    "| Caso | Errore cercato | Con il colpevole | Senza il colpevole | Con l'innocuo | Senza l'innocuo | Esito |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...cases.map(
      ({ id, mistake, culprit, harmless, outcome }) =>
        `| ${[id, mistake, cell(culprit, "with"), cell(culprit, "without"), cell(harmless, "with"), cell(harmless, "without"), OUTCOMES[outcome]].join(" | ")} |`,
    ),
    "",
    "## Risposte",
    "",
    "Da rileggere: la regola cerca solo un testo e può sbagliare.",
  ];
  for (const { id, answers } of cases) {
    for (const { title, code } of answers) {
      lines.push("", `### ${id}, ${title}`, "", "~~~", code.trimEnd(), "~~~");
    }
  }
  return `${lines.join("\n")}\n`;
}
