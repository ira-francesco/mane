// Entry point of the agent process (an Electron utilityProcess). The agent
// loop of @mane/core will be wired here in the next tasks.
import type { AgentMessage } from "@mane/shared";

// Keeps the process alive until the main process ends it.
process.parentPort.on("message", () => {
  // No message is defined yet.
});

const ready: AgentMessage = { type: "ready" };
process.parentPort.postMessage(ready);
