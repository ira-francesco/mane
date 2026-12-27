import {
  appStateSchema,
  changeListSchema,
  type ChangeList,
  type Decision,
  commandResultSchema,
  comparisonResultSchema,
  type ComparisonResult,
  fileContentSchema,
  fileListSchema,
  stepContextResultSchema,
  type StepContextResult,
  stepPreviewResultSchema,
  type StepPreviewResult,
  type ItemChange,
  type MistakeRule,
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

  async openFolder(discardChanges: boolean): Promise<CommandResult> {
    return commandResultSchema.parse(
      await this.#api.openFolder(discardChanges),
    );
  }

  async listFiles(): Promise<FileList> {
    return fileListSchema.parse(await this.#api.listFiles());
  }

  async readFile(path: string): Promise<FileContentResult> {
    return fileContentSchema.parse(await this.#api.readFile(path));
  }

  async writeFile(
    path: string,
    before: string,
    text: string,
  ): Promise<FileContentResult> {
    return fileContentSchema.parse(
      await this.#api.writeFile(path, before, text),
    );
  }

  async readStep(stepId: string): Promise<StepContextResult> {
    return stepContextResultSchema.parse(await this.#api.readStep(stepId));
  }

  async previewStep(
    stepId: string,
    changes: ItemChange[],
  ): Promise<StepPreviewResult> {
    return stepPreviewResultSchema.parse(
      await this.#api.previewStep(stepId, changes),
    );
  }

  async sendMessage(message: string): Promise<CommandResult> {
    return commandResultSchema.parse(await this.#api.sendMessage(message));
  }

  async restartFrom(
    stepId: string,
    changes: ItemChange[],
    confirmed: boolean,
  ): Promise<CommandResult> {
    return commandResultSchema.parse(
      await this.#api.restartFrom(stepId, changes, confirmed),
    );
  }

  async switchBranch(
    tipId: string,
    confirmed: boolean,
  ): Promise<CommandResult> {
    return commandResultSchema.parse(
      await this.#api.switchBranch(tipId, confirmed),
    );
  }

  async compareBranch(tipId: string): Promise<ComparisonResult> {
    return comparisonResultSchema.parse(await this.#api.compareBranch(tipId));
  }

  async cancelTurn(): Promise<void> {
    await this.#api.cancelTurn();
  }

  async startTest(
    stepId: string,
    itemId: string,
    rule: MistakeRule,
  ): Promise<CommandResult> {
    return commandResultSchema.parse(
      await this.#api.startTest(stepId, itemId, rule),
    );
  }

  async cancelTest(): Promise<void> {
    await this.#api.cancelTest();
  }

  async listChanges(): Promise<ChangeList> {
    return changeListSchema.parse(await this.#api.listChanges());
  }

  async decideBlock(
    path: string,
    blockId: string,
    decision: Decision,
  ): Promise<CommandResult> {
    return commandResultSchema.parse(
      await this.#api.decideBlock(path, blockId, decision),
    );
  }

  async acceptFile(path: string, blockIds: string[]): Promise<CommandResult> {
    return commandResultSchema.parse(
      await this.#api.acceptFile(path, blockIds),
    );
  }

  async useDiskFile(path: string): Promise<CommandResult> {
    return commandResultSchema.parse(await this.#api.useDiskFile(path));
  }

  async answerClose(close: boolean): Promise<void> {
    await this.#api.answerClose(close);
  }

  onState(listener: (state: AppState) => void): () => void {
    return this.#api.onState((state) => {
      listener(appStateSchema.parse(state));
    });
  }
}
