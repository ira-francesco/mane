// Entry point of `npm run record:test`. It only shows the plan, unless it is
// given `--pay`: then it uses the real API and costs money.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnthropicModelClient } from "./model/anthropic-client.js";
import {
  recordTest,
  savedExampleSchema,
  TEST_LIMITS,
  TEST_RULE,
} from "./record-test.js";

const RECORDINGS = join(import.meta.dirname, "../../../recordings");
const TARGET = join(RECORDINGS, "invoices-test.json");

async function main(args: string[]): Promise<number> {
  const unknown = args.find((arg) => arg !== "--pay");
  if (unknown !== undefined) {
    console.error(`Unknown option: ${unknown}`);
    return 1;
  }
  const saved = savedExampleSchema.parse(
    JSON.parse(await readFile(join(RECORDINGS, "invoices.json"), "utf8")),
  );
  const newFolder = () => mkdtemp(join(tmpdir(), "mane-record-test-"));
  const { plan } = await recordTest(null, await newFolder(), saved);
  console.log(
    `${saved.restart.without}, at step ${String(saved.restart.step)}: the code has "${TEST_RULE.text}".`,
  );
  console.log(
    `At most ${String(plan.requests)} requests, about $${plan.costUsd.toFixed(4)} if all are needed. No request starts after $${TEST_LIMITS.sessionUsd.toFixed(2)}.`,
  );
  // Repeating until it goes well would prove nothing.
  if (existsSync(TARGET)) {
    console.error(`It was already recorded: ${TARGET}`);
    return 1;
  }
  if (!args.includes("--pay")) {
    console.log("Nothing was sent. To run it: npm run record:test -- --pay");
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
  const base = await newFolder();
  console.log(`Everything is saved in ${base}`);
  const { recording } = await recordTest(
    new AnthropicModelClient(apiKey),
    base,
    saved,
  );
  if (!recording) throw new Error("Nothing was recorded.");
  const { result, problem, answers, costUsd } = recording;
  // An attempt that was stopped is not a result: it may be run again.
  const file = result ? TARGET : join(base, "answers.json");
  await writeFile(file, `${JSON.stringify(recording, null, 2)}\n`, {
    flag: "wx",
  });
  console.log(
    `Requests: ${String(answers.length)}. Cost: $${costUsd.toFixed(4)}.`,
  );
  console.log(`Written: ${file}`);
  if (!result) {
    console.error(`Stopped: ${problem}`);
    return 1;
  }
  console.log(`Outcome: ${result.verdict} ${JSON.stringify(result.counts)}`);
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
