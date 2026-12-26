import {
  appStateSchema,
  commandResultSchema,
  fileContentSchema,
  fileListSchema,
  type FileContentResult,
  type FileList,
  type AppBridge,
  type AppState,
  type CommandResult,
  type PreloadApi,
} from "@mane/shared";
import { STRINGS } from "./strings";

/** The real bridge, through the preload script. */
export class ElectronBridge implements AppBridge {
  readonly #api: PreloadApi;

  constructor(api: PreloadApi) {
    this.#api = api;
  }

  /** The only place that reads `window.agentApi`. */
  static fromWindow(): ElectronBridge {
    const { agentApi } = window as Window & { agentApi?: PreloadApi };
    if (!agentApi) throw new Error(STRINGS.noBridge);
    return new ElectronBridge(agentApi);
  }

  async getState(): Promise<AppState> {
    return appStateSchema.parse(await this.#api.getState());
  }

  async restartAgent(): Promise<void> {
    await this.#api.restartAgent();
  }

  async setApiKey(apiKey: string): Promise<CommandResult> {
    return commandResultSchema.parse(await this.#api.setApiKey(apiKey));
  }

  async openFolder(): Promise<CommandResult> {
    return commandResultSchema.parse(await this.#api.openFolder());
  }

  async listFiles(): Promise<FileList> {
    return fileListSchema.parse(await this.#api.listFiles());
  }

  async readFile(path: string): Promise<FileContentResult> {
    return fileContentSchema.parse(await this.#api.readFile(path));
  }

  async sendMessage(message: string): Promise<CommandResult> {
    return commandResultSchema.parse(await this.#api.sendMessage(message));
  }

  async cancelTurn(): Promise<void> {
    await this.#api.cancelTurn();
  }

  onState(listener: (state: AppState) => void): () => void {
    return this.#api.onState((state) => {
      listener(appStateSchema.parse(state));
    });
  }
}
