import * as z from "zod";

export const agentStatusSchema = z.enum(["starting", "running", "crashed"]);
export type AgentStatus = z.infer<typeof agentStatusSchema>;

/** Names of the messages between the window and the main process. */
export const IPC = {
  getAgentStatus: "agent:get-status",
  restartAgent: "agent:restart",
  agentStatus: "agent:status",
} as const;

/** The window commands take no arguments: anything else is rejected. */
export const noArgumentsSchema = z.tuple([]);

/** Messages from the agent process to the main process. */
export const agentMessageSchema = z.strictObject({ type: z.literal("ready") });
export type AgentMessage = z.infer<typeof agentMessageSchema>;

/**
 * What the preload script exposes as `window.agentApi`. The values are
 * `unknown` on purpose: the interface validates them before using them.
 */
export interface PreloadApi {
  getAgentStatus(): Promise<unknown>;
  restartAgent(): Promise<unknown>;
  /** Returns a function that removes the listener. */
  onAgentStatus(listener: (status: unknown) => void): () => void;
}

/** The only way the interface talks to the outside world. */
export interface AppBridge {
  getAgentStatus(): Promise<AgentStatus>;
  restartAgent(): Promise<void>;
  /** Returns a function that removes the listener. */
  onAgentStatus(listener: (status: AgentStatus) => void): () => void;
}
