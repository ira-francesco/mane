import { agentMessageSchema, type AgentStatus } from "@mane/shared";

/** The part of a utilityProcess that the supervisor needs. */
export interface AgentChild {
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  kill(): unknown;
}

export interface AgentSupervisorOptions {
  spawn: () => AgentChild;
  onStatus: (status: AgentStatus) => void;
  logError: (message: string) => void;
}

/** Starts the agent process, notices when it stops and starts it again. */
export class AgentSupervisor {
  #status: AgentStatus = "starting";
  #child: AgentChild | null = null;
  readonly #options: AgentSupervisorOptions;

  constructor(options: AgentSupervisorOptions) {
    this.#options = options;
  }

  get status(): AgentStatus {
    return this.#status;
  }

  /** Does nothing if the process is already there. */
  start(): void {
    if (this.#child) return;
    this.#setStatus("starting");
    let child: AgentChild;
    try {
      child = this.#options.spawn();
    } catch (error) {
      this.#options.logError(`The agent did not start: ${String(error)}`);
      this.#setStatus("crashed");
      return;
    }
    this.#child = child;
    child.on("message", (message) => {
      if (this.#child !== child) return;
      if (!agentMessageSchema.safeParse(message).success) {
        this.#options.logError("Rejected an invalid message from the agent.");
        return;
      }
      this.#setStatus("running");
    });
    child.on("exit", (code) => {
      // A process stopped by `stop` is not a crash.
      if (this.#child !== child) return;
      this.#child = null;
      this.#options.logError(`The agent stopped with code ${String(code)}.`);
      this.#setStatus("crashed");
    });
  }

  stop(): void {
    const child = this.#child;
    this.#child = null;
    child?.kill();
  }

  #setStatus(status: AgentStatus): void {
    this.#status = status;
    this.#options.onStatus(status);
  }
}
