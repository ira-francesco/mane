// Entry point of `npm run record`. Uses the real API and costs money.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnthropicModelClient } from "./model/anthropic-client.js";
import { recordExample } from "./record.js";

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error(
    "ANTHROPIC_API_KEY is missing: add it to the .env file of the project.",
  );
  process.exitCode = 1;
} else {
  // Left there, whatever the outcome: it was paid for.
  const base = await mkdtemp(join(tmpdir(), "mane-record-"));
  const { answers, problem } = await recordExample(
    new AnthropicModelClient(apiKey),
    base,
    (line) => {
      console.log(line);
    },
  );
  const file = join(base, "answers.json");
  await writeFile(file, `${JSON.stringify(answers, null, 2)}\n`);
  console.log(`Written: ${file}`);
  process.exitCode = problem === null ? 0 : 1;
}
