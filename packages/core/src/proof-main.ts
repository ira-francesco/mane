// Entry point of `npm run proof`. It only shows the plan, unless it is given
// `--pay`: then it uses the real API and costs money.
import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnthropicModelClient } from "./model/anthropic-client.js";
import { PROOF_CASES } from "./proof-cases.js";
import {
  estimateProof,
  LEAST_FOUND,
  PROOF_LIMIT_USD,
  proofReport,
  runProof,
} from "./proof.js";

// The first attempt, when each repetition was a single request, is next to it.
const REPORT = join(
  import.meta.dirname,
  "../../../prova/risultati-confronto-2.md",
);

async function main(args: string[]): Promise<number> {
  const unknown = args.find((arg) => arg !== "--pay");
  if (unknown !== undefined) {
    console.error(`Unknown option: ${unknown}`);
    return 1;
  }
  const { requests, costUsd } = estimateProof();
  console.log(
    `${String(PROOF_CASES.length)} cases, at most ${String(requests)} requests, about $${costUsd.toFixed(3)} if all are needed.`,
  );
  console.log(`No request starts after $${PROOF_LIMIT_USD.toFixed(2)}.`);
  for (const { id, ruleText } of PROOF_CASES) {
    console.log(`  ${id}: the code has "${ruleText}"`);
  }
  // Repeating until it goes well would prove nothing.
  if (existsSync(REPORT)) {
    console.error(`There is already a result: ${REPORT}`);
    return 1;
  }
  if (!args.includes("--pay")) {
    console.log("Nothing was sent. To run it: npm run proof -- --pay");
    return 0;
  }
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error(
      "ANTHROPIC_API_KEY is missing: add it to the .env file of the project.",
    );
    return 1;
  }
  // Left there, whatever the outcome: it was paid for.
  const base = await mkdtemp(join(tmpdir(), "mane-proof-"));
  console.log(`Everything is saved in ${base}`);
  const result = await runProof(
    new AnthropicModelClient(apiKey),
    base,
    (line) => {
      console.log(line);
    },
  );
  const stopped = result.cases.some(({ outcome }) => outcome === "stopped");
  // An attempt that was stopped is not a result: it may be run again.
  const file = stopped ? join(base, "report.md") : REPORT;
  await writeFile(file, proofReport(result), { flag: "wx" });
  console.log(
    `\nFound in ${String(result.found)} cases of ${String(PROOF_CASES.length)}, at least ${String(LEAST_FOUND)} are needed.`,
  );
  console.log(
    `Requests: ${String(result.requests)}. Cost: $${result.costUsd.toFixed(4)}.`,
  );
  console.log(`Written: ${file}`);
  return !stopped && result.found >= LEAST_FOUND ? 0 : 1;
}

process.exitCode = await main(process.argv.slice(2));
