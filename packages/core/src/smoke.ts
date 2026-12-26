// One real request from start to end on a throwaway project. `smoke-main.ts`
// runs it with the real model, which costs money; the test uses the fake one.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as z from "zod";
import { createAgentSession, runTurn } from "./agent/run-turn.js";
import { contentBlockSchema, type ModelClient } from "./model/model-client.js";
import { SnapshotRepository } from "./snapshot-repo.js";
import { StepLog } from "./step-log.js";
import { createWorkingCopy } from "./working-copy.js";

export const SMOKE_LIMITS = { sessionUsd: 0.02, monthUsd: 0.02 };
const MAX_SMOKE_STEPS = 6;

const PROJECT: Record<string, string> = {
  "cart.ts": `export interface Item {
  name: string;
  price: number;
  quantity: number;
}

export function total(items: Item[]): number {
  return items.reduce((sum, item) => sum + item.price, 0);
}
`,
  "checkout.ts": `import { total, type Item } from "./cart";

export function receipt(items: Item[]): string {
  return \`Total: \${total(items).toFixed(2)}\`;
}
`,
};

const MESSAGE =
  "The total of the cart ignores the quantity of each item. Fix it.";

/** Returns true if the turn ended well and changed a file. */
export async function runSmoke(
  model: ModelClient,
  print: (line: string) => void,
): Promise<boolean> {
  const base = await mkdtemp(join(tmpdir(), "mane-smoke-"));
  try {
    const project = join(base, "project");
    await mkdir(project);
    for (const [path, content] of Object.entries(PROJECT)) {
      await writeFile(join(project, path), content);
    }
    const workTree = join(base, "copy");
    await createWorkingCopy(project, workTree);
    const snapshots = await SnapshotRepository.open({
      dataDir: join(base, "data"),
      workTree,
    });
    const log = StepLog.open(join(base, "steps.db"));
    try {
      const { id: sessionId } = createAgentSession(log, project);
      print(`Request: ${MESSAGE}\n`);
      const result = await runTurn({
        sessionId,
        message: MESSAGE,
        log,
        snapshots,
        model,
        workTree,
        limits: SMOKE_LIMITS,
        maxSteps: MAX_SMOKE_STEPS,
      });

      let changed = 0;
      for (const [index, step] of log.listSteps(sessionId).entries()) {
        const used = step.usage
          ? `${String(step.usage.inputTokens)} in, ${String(step.usage.outputTokens)} out`
          : "no usage";
        print(`Step ${String(index + 1)}: ${step.status} (${used})`);
        for (const item of step.newItems) {
          if (item.kind !== "assistant") {
            print(`  ${item.kind}: ${item.source}`);
            continue;
          }
          for (const block of z.array(contentBlockSchema).parse(item.content)) {
            if (block.type === "text") print(`  says: ${block.text}`);
          }
        }
        for (const edit of log.listEdits(step.id)) {
          changed++;
          print(`\n--- ${edit.path} before\n${edit.before ?? "(new file)"}`);
          print(`+++ ${edit.path} after\n${edit.after}`);
        }
      }
      print(
        `Result: ${result.status}${result.message ? ` - ${result.message}` : ""}`,
      );
      print(`Files changed: ${String(changed)}`);
      print(`Cost: $${log.totalCost({ sessionId }).toFixed(6)}`);
      return result.status === "done" && changed > 0;
    } finally {
      log.close();
    }
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}
