// What the window can do, and the state it sees. No Electron here.
import type { AppState, CommandResult, Project } from "@mane/shared";
import { AgentSupervisor, type AgentChild } from "./agent-supervisor.js";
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
      const result = await this.#agent.openFolder(folder);
      if ("error" in result) return { error: result.error };
      this.#project = result.project;
      this.#publish();
      return { error: null };
    } finally {
      this.#opening = false;
    }
  }

  #sendKey(): void {
    const { key } = this.#options.keys;
    if (key !== null) this.#agent.send({ type: "set-api-key", apiKey: key });
  }

  #publish(): void {
    this.#options.publish(this.state);
  }
}
