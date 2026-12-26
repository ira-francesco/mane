// What the window can do, and the state it sees. No Electron here.
import type {
  AppState,
  CommandError,
  CommandResult,
  FileContentResult,
  FileList,
  Project,
} from "@mane/shared";
import {
  AgentSupervisor,
  type AgentChild,
  type AgentReply,
  type NoAgent,
} from "./agent-supervisor.js";
import type { ApiKeyStore } from "./api-key.js";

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
  readonly #agent: AgentSupervisor;
  readonly #options: AppControllerOptions;

  constructor(options: AppControllerOptions) {
    this.#options = options;
    this.#agent = new AgentSupervisor({
      spawn: options.spawnAgent,
      onStatus: () => {
        this.#publish();
      },
      onReady: (git) => {
        this.#git = git;
        this.#sendKey();
        this.#publish();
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

  async openFolder(): Promise<CommandResult> {
    if (this.#git === false) return { error: "git-missing" };
    // A second request while the first is in progress does nothing.
    if (this.#opening) return { error: null };
    this.#opening = true;
    try {
      const folder = await this.#options.chooseFolder();
      if (folder === null) return { error: null };
      const reply = await this.#agent.request({ type: "open-folder", folder });
      if (reply.type !== "folder-opened") {
        return { error: errorOf(reply, "folder-failed") };
      }
      this.#project = reply.project;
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
