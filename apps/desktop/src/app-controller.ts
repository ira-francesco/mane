// What the window can do, and the state it sees. No Electron here.
import type {
  AppState,
  ChangeList,
  Decision,
  CommandError,
  CommandResult,
  FileContentResult,
  FileList,
  Project,
  StepSummary,
  Turn,
} from "@mane/shared";
import {
  AgentSupervisor,
  type AgentChild,
  type AgentEvent,
  type AgentReply,
  type AgentRequest,
  type NoAgent,
} from "./agent-supervisor.js";
import type { ApiKeyStore } from "./api-key.js";

/** How long to wait for the list of changes before asking anyway. */
const CLOSE_CHECK_MS = 3000;

export interface AppControllerOptions {
  keys: ApiKeyStore;
  spawnAgent: () => AgentChild;
  /** The system window that picks a folder; `null` if the user cancels. */
  chooseFolder: () => Promise<string | null>;
  publish: (state: AppState) => void;
  logError: (message: string) => void;
}

export class AppController {
  #git: boolean | null = null;
  #project: Project | null = null;
  #opening = false;
  #closing: "no" | "checking" | "asking" = "no";
  #steps: StepSummary[] = [];
  #turn: Turn | null = null;
  readonly #agent: AgentSupervisor;
  readonly #options: AppControllerOptions;

  constructor(options: AppControllerOptions) {
    this.#options = options;
    this.#agent = new AgentSupervisor({
      spawn: options.spawnAgent,
      onStatus: (status) => {
        if (status === "crashed") this.#stopTurn();
        this.#publish();
      },
      onReady: (git) => {
        this.#git = git;
        this.#sendKey();
        this.#publish();
      },
      onEvent: (event) => {
        this.#receive(event);
      },
      logError: options.logError,
    });
  }

  get state(): AppState {
    return {
      agent: this.#agent.status,
      apiKey: this.#options.keys.state,
      git: this.#git,
      project: this.#project,
      steps: this.#steps,
      turn: this.#turn,
      closing: this.#closing === "asking",
    };
  }

  async start(): Promise<void> {
    await this.#options.keys.load();
    this.#agent.start();
  }

  stop(): void {
    this.#agent.stop();
  }

  restartAgent(): void {
    this.#agent.start();
  }

  async setApiKey(key: string): Promise<CommandResult> {
    const saved = await this.#options.keys.set(key);
    this.#sendKey();
    this.#publish();
    return { error: saved ? null : "key-not-saved" };
  }

  async openFolder(discardChanges: boolean): Promise<CommandResult> {
    if (this.#git === false) return { error: "git-missing" };
    // Two sessions would get mixed.
    if (this.#turn?.status === "running") return { error: "turn-running" };
    // A second request while the first is in progress does nothing.
    if (this.#opening) return { error: null };
    this.#opening = true;
    try {
      if (!discardChanges && (await this.listChanges()).changes.length > 0) {
        return { error: "unreviewed-changes" };
      }
      const folder = await this.#options.chooseFolder();
      if (folder === null) return { error: null };
      const reply = await this.#agent.request({ type: "open-folder", folder });
      if (reply.type !== "folder-opened") {
        return { error: errorOf(reply, "folder-failed") };
      }
      this.#project = reply.project;
      this.#steps = [];
      this.#turn = null;
      this.#publish();
      return { error: null };
    } finally {
      this.#opening = false;
    }
  }

  async listFiles(): Promise<FileList> {
    if (!this.#project) return { error: "no-project", files: [] };
    const reply = await this.#agent.request({
      type: "list-files",
      sessionId: this.#project.id,
    });
    return reply.type === "files-listed"
      ? { error: null, files: reply.files }
      : { error: errorOf(reply, "files-failed"), files: [] };
  }

  async readFile(path: string): Promise<FileContentResult> {
    if (!this.#project) return { kind: "error", error: "no-project" };
    const reply = await this.#agent.request({
      type: "read-file",
      sessionId: this.#project.id,
      path,
    });
    return reply.type === "file-read"
      ? reply.file
      : { kind: "error", error: errorOf(reply, "file-failed") };
  }

  sendMessage(message: string): CommandResult {
    if (!this.#project) return { error: "no-project" };
    if (this.#options.keys.key === null) return { error: "key-missing" };
    if (this.#agent.status !== "running") {
      return { error: "agent-not-running" };
    }
    if (this.#turn?.status === "running") return { error: "turn-running" };
    this.#turn = { status: "running", message: "" };
    this.#publish();
    this.#agent.send({
      type: "send-message",
      sessionId: this.#project.id,
      message,
    });
    return { error: null };
  }

  cancelTurn(): void {
    this.#agent.send({ type: "cancel-turn" });
  }

  #receive(event: AgentEvent): void {
    // News of a session that is no longer open.
    if (event.sessionId !== this.#project?.id) return;
    if (event.type === "turn-ended") {
      this.#turn = event.turn;
    } else {
      const index = this.#steps.findIndex((step) => step.id === event.step.id);
      this.#steps =
        index === -1
          ? [...this.#steps, event.step]
          : this.#steps.with(index, event.step);
    }
    this.#publish();
  }

  /** The agent is gone: its turn cannot go on. */
  #stopTurn(): void {
    if (this.#turn?.status !== "running") return;
    this.#turn = {
      status: "failed",
      message: "The agent stopped during the turn.",
    };
    this.#steps = this.#steps.map((step) =>
      step.status === "pending" ? { ...step, status: "failed" } : step,
    );
  }

  /**
   * True if the window may close now. Otherwise the user is asked, and a second
   * attempt to close is taken as a yes: a broken page must not trap the app.
   */
  async requestClose(): Promise<boolean> {
    if (this.#closing === "asking") return true;
    if (this.#closing === "checking") return false;
    if (!this.#project || this.#agent.status !== "running") return true;
    this.#closing = "checking";
    const left = this.#turn?.status === "running" || (await this.#hasChanges());
    this.#closing = left ? "asking" : "no";
    if (left) this.#publish();
    return !left;
  }

  keepOpen(): void {
    this.#closing = "no";
    this.#publish();
  }

  /** Also true when it cannot be known: better one question too many. */
  async #hasChanges(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<true>((resolve) => {
      timer = setTimeout(resolve, CLOSE_CHECK_MS, true);
    });
    const known = this.listChanges().then(
      ({ error, changes }) => error !== null || changes.length > 0,
    );
    try {
      return await Promise.race([known, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  async listChanges(): Promise<ChangeList> {
    if (!this.#project) return { error: "no-project", changes: [] };
    const reply = await this.#agent.request({
      type: "list-changes",
      sessionId: this.#project.id,
    });
    return reply.type === "changes-listed"
      ? { error: null, changes: reply.changes }
      : { error: errorOf(reply, "review-failed"), changes: [] };
  }

  decideBlock(
    path: string,
    blockId: string,
    decision: Decision,
  ): Promise<CommandResult> {
    return this.#review((sessionId) => ({
      type: "decide-block",
      sessionId,
      path,
      blockId,
      decision,
    }));
  }

  useDiskFile(path: string): Promise<CommandResult> {
    return this.#review((sessionId) => ({
      type: "use-disk-file",
      sessionId,
      path,
    }));
  }

  /** Decisions are taken only when the agent is not changing the files. */
  async #review(
    request: (sessionId: string) => AgentRequest,
  ): Promise<CommandResult> {
    if (!this.#project) return { error: "no-project" };
    if (this.#turn?.status === "running") return { error: "turn-running" };
    const reply = await this.#agent.request(request(this.#project.id));
    return {
      error: reply.type === "decided" ? null : errorOf(reply, "review-failed"),
    };
  }

  #sendKey(): void {
    const { key } = this.#options.keys;
    if (key !== null) this.#agent.send({ type: "set-api-key", apiKey: key });
  }

  #publish(): void {
    this.#options.publish(this.state);
  }
}

/** The error to show when the agent did not give the expected answer. */
function errorOf(
  reply: AgentReply | NoAgent,
  fallback: CommandError,
): CommandError {
  if (reply.type === "no-agent") return "agent-not-running";
  return reply.type === "request-failed" ? reply.error : fallback;
}
