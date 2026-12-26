import {
  agentStatusSchema,
  type AgentStatus,
  type AppBridge,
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

  async getAgentStatus(): Promise<AgentStatus> {
    return agentStatusSchema.parse(await this.#api.getAgentStatus());
  }

  async restartAgent(): Promise<void> {
    await this.#api.restartAgent();
  }

  onAgentStatus(listener: (status: AgentStatus) => void): () => void {
    return this.#api.onAgentStatus((status) => {
      listener(agentStatusSchema.parse(status));
    });
  }
}
