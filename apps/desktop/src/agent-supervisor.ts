import { randomUUID } from "node:crypto";
import {
  fromAgentMessageSchema,
  type AgentStatus,
  type FromAgentMessage,
  type ToAgentMessage,
} from "@mane/shared";

/** The part of a utilityProcess that the supervisor needs. */
export interface AgentChild {
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  postMessage(message: unknown): void;
  kill(): unknown;
}

export interface AgentSupervisorOptions {
  spawn: () => AgentChild;
  onStatus: (status: AgentStatus) => void;
  /** Called at every start, also after a crash: the new process knows nothing. */
  onReady: (git: boolean) => void;
  onEvent: (event: AgentEvent) => void;
  logError: (message: string) => void;
}

/** An answer of the agent to a request. */
export type AgentReply = Extract<FromAgentMessage, { requestId: string }>;
/** What the agent says on its own, about a turn. */
export type AgentEvent = Extract<FromAgentMessage, { sessionId: string }>;
export interface NoAgent {
  type: "no-agent";
}

type WithoutId<T> = T extends unknown ? Omit<T, "requestId"> : never;
export type AgentRequest = WithoutId<
  Extract<ToAgentMessage, { requestId: string }>
>;

/** Starts the agent process, notices when it stops and starts it again. */
export class AgentSupervisor {
  #status: AgentStatus = "starting";
  #child: AgentChild | null = null;
  readonly #options: AgentSupervisorOptions;
  /** Requests waiting for an answer, by request id. */
  readonly #pending = new Map<string, (result: AgentReply | NoAgent) => void>();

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
      if (this.#child === child) this.#receive(message);
    });
    child.on("exit", (code) => {
      // A process stopped by `stop` is not a crash.
      if (this.#child !== child) return;
      this.#child = null;
      this.#options.logError(`The agent stopped with code ${String(code)}.`);
      this.#failPending();
      this.#setStatus("crashed");
    });
  }

  stop(): void {
    const child = this.#child;
    this.#child = null;
    this.#failPending();
    child?.kill();
  }

  /** Does nothing if the agent is not running: it asks again when ready. */
  send(message: ToAgentMessage): void {
    this.#child?.postMessage(message);
  }

  /** Sends a request and waits for the answer. */
  request(request: AgentRequest): Promise<AgentReply | NoAgent> {
    if (this.#status !== "running" || !this.#child) {
      return Promise.resolve({ type: "no-agent" });
    }
    const requestId = randomUUID();
    return new Promise((resolve) => {
      this.#pending.set(requestId, resolve);
      this.send({ ...request, requestId });
    });
  }

  #receive(data: unknown): void {
    const message = fromAgentMessageSchema.safeParse(data);
    if (!message.success) {
      this.#options.logError("Rejected an invalid message from the agent.");
      return;
    }
    if (message.data.type === "ready") {
      this.#setStatus("running");
      this.#options.onReady(message.data.git);
      return;
    }
    if (!("requestId" in message.data)) {
      this.#options.onEvent(message.data);
      return;
    }
    const { requestId } = message.data;
    const resolve = this.#pending.get(requestId);
    this.#pending.delete(requestId);
    resolve?.(message.data);
  }

  #failPending(): void {
    for (const resolve of this.#pending.values()) {
      resolve({ type: "no-agent" });
    }
    this.#pending.clear();
  }

  #setStatus(status: AgentStatus): void {
    this.#status = status;
    this.#options.onStatus(status);
  }
}
