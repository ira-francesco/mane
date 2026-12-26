// Entry point of `npm run smoke`. Uses the real API and costs money.
import { AnthropicModelClient } from "./model/anthropic-client.js";
import { runSmoke } from "./smoke.js";

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error(
    "ANTHROPIC_API_KEY is missing: add it to the .env file of the project.",
  );
  process.exitCode = 1;
} else {
  const ok = await runSmoke(new AnthropicModelClient(apiKey), (line) => {
    console.log(line);
  });
  process.exitCode = ok ? 0 : 1;
}
