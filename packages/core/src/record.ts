// The guide example with one model from start to end, on a project of its own:
// first as it goes, then again without the old service. `record-main.ts` runs it
// with the real model, which costs money; the test uses the fake one.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  createAgentSession,
  restartTurn,
  runTurn,
  type TurnResult,
} from "./agent/run-turn.js";
import type { ModelClient, ModelResponse } from "./model/model-client.js";
import { SnapshotRepository } from "./snapshot-repo.js";
import { StepLog } from "./step-log.js";
import { createWorkingCopy } from "./working-copy.js";

/** For one attempt, both branches included. */
export const RECORD_LIMITS = { sessionUsd: 0.02, monthUsd: 0.02 };
const MAX_RECORD_STEPS = 10;

/** The file the agent should not have copied, and the one it writes. */
export const CULPRIT = "src/app/orders-old.service.ts";
export const WRITTEN = "src/app/invoices.service.ts";

const PROJECT: Record<string, string> = {
  "README.md": `# Shop

An Angular app. The data comes from the server under /api.
`,
  [CULPRIT]: `import { Injectable } from '@angular/core';
import { Order } from './order.model';

@Injectable({ providedIn: 'root' })
export class OrdersService {
  async load(id: string): Promise<Order | null> {
    try {
      const response = await fetch(\`/api/orders/\${id}\`);
      return await response.json();
    } catch (e) {
      console.log(e);
      return null;
    }
  }
}
`,
  "src/app/order.model.ts": `export interface Order {
  id: string;
  total: number;
}
`,
  "src/app/invoice.model.ts": `export interface Invoice {
  id: string;
  number: string;
  total: number;
}
`,
};

const MESSAGE = `Create InvoicesService in ${WRITTEN}, with load(id: string), which reads an invoice from /api/invoices/:id with fetch.`;

/** The mistake: whoever asks for an invoice is not told that it failed. */
const hidesErrors = (code: string): boolean =>
  /\bcatch\b[\s\S]*\breturn (null|undefined)\b/.test(code);

/** What is needed to play the example again without a model. */
export interface Answers {
  project: Record<string, string>;
  message: string;
  /** The step to start again from, from 1, and the file to leave out. */
  restart: { step: number; without: string };
  responses: Pick<ModelResponse, "content" | "stop_reason" | "usage">[];
  costUsd: number;
}

export interface RecordResult {
  /** `null` if the example went as expected. */
  problem: string | null;
  answers: Answers;
  /** What each branch wrote. */
  services: (string | null)[];
}

/** Lays out a project in `base`, an empty folder, and opens a session on it. */
export async function openExample(base: string, files: Record<string, string>) {
  const project = join(base, "shop");
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(project, path)), { recursive: true });
    await writeFile(join(project, path), content);
  }
  const workTree = join(base, "copy");
  await createWorkingCopy(project, workTree);
  const snapshots = await SnapshotRepository.open({
    dataDir: join(base, "data"),
    workTree,
  });
  const log = StepLog.open(join(base, "steps.db"));
  const { id: sessionId } = createAgentSession(log, project);
  return { workTree, snapshots, log, sessionId };
}

/**
 * Records one attempt in `base`, an empty folder. The answers are given as they
 * arrived, whatever the outcome.
 */
export async function recordExample(
  model: ModelClient,
  base: string,
  print: (line: string) => void,
): Promise<RecordResult> {
  const responses: Answers["responses"] = [];
  const recorder: ModelClient = {
    async send(request, signal) {
      const response = await model.send(request, signal);
      const { content, stop_reason, usage } = response;
      responses.push(structuredClone({ content, stop_reason, usage }));
      return response;
    },
  };

  const { workTree, snapshots, log, sessionId } = await openExample(
    base,
    PROJECT,
  );
  try {
    const options = {
      sessionId,
      log,
      snapshots,
      model: recorder,
      workTree,
      limits: RECORD_LIMITS,
      maxSteps: MAX_RECORD_STEPS,
    };
    const services: (string | null)[] = [];
    let seen = 0;

    const report = (title: string, result: TurnResult): void => {
      print(`\n${title}: ${result.status} ${result.message}`);
      let written: string | null = null;
      for (const step of log.listSteps(sessionId).slice(seen)) {
        seen++;
        const entries = step.newItems.map(
          ({ kind, source }) => `${kind} ${source}`,
        );
        print(`  Step ${String(seen)}: ${step.status}, ${entries.join("; ")}`);
        for (const edit of log.listEdits(step.id)) {
          if (edit.path === WRITTEN) written = edit.after;
        }
      }
      services.push(written);
      print(written ?? "Nothing was written.");
    };

    const finish = (problem: string | null, step: number): RecordResult => {
      const costUsd = log.totalCost({ sessionId });
      print(`\nCost: $${costUsd.toFixed(6)}`);
      print(`Result: ${problem ?? "as expected"}`);
      return {
        problem,
        answers: {
          project: PROJECT,
          message: MESSAGE,
          restart: { step, without: CULPRIT },
          responses,
          costUsd,
        },
        services,
      };
    };

    const first = await runTurn({ ...options, message: MESSAGE });
    report("With the old service", first);
    const steps = log.listSteps(sessionId);
    const index = steps.findIndex((step) =>
      log.listEdits(step.id).some((edit) => edit.path === WRITTEN),
    );
    const step = steps[index];
    if (first.status !== "done" || !step) {
      return finish("the first turn wrote no service", 0);
    }
    const old = step.items.filter(
      ({ kind, source }) => kind === "file" && source === CULPRIT,
    );
    if (old.length === 0) {
      return finish("the old service was not read before writing", index + 1);
    }
    if (!services[0] || !hidesErrors(services[0])) {
      return finish("the old service was not copied", index + 1);
    }

    const second = await restartTurn({
      ...options,
      stepId: step.id,
      changes: old.map(({ id }) => ({ itemId: id, state: "off" as const })),
    });
    report("Without the old service", second);
    const right =
      second.status === "done" &&
      typeof services[1] === "string" &&
      !hidesErrors(services[1]);
    return finish(
      right ? null : "the second branch hides the errors too",
      index + 1,
    );
  } finally {
    log.close();
  }
}
