import type { AgentStatus } from "@mane/shared";

/** Every text of the interface. */
export const STRINGS = {
  agentStatus: {
    starting: "Starting the agent…",
    running: "The agent is running.",
    crashed: "The agent stopped unexpectedly.",
  } satisfies Record<AgentStatus, string>,
  restartAgent: "Restart agent",
  bridgeError: "Cannot reach the app. Close it and open it again.",
  noBridge: "This page must be opened inside the app.",
};
