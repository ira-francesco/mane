import type {
  AppBridge,
  AppState,
  BranchSummary,
  ChangeList,
  CommandResult,
  ComparisonResult,
  Decision,
  FileContentResult,
  FileList,
  ItemChange,
  RecordedView,
  Recording,
  StepContextResult,
  StepPreviewResult,
} from "@mane/shared";

const DONE: CommandResult = { error: null };
/** For what cannot be asked in a recording: the window does not offer it. */
const REFUSED: CommandResult = { error: "agent-not-running" };

/**
 * Plays a recorded session: no agent, no network, nothing written on the disk.
 * What the user decides about the changes is kept here only.
 */
export class RecordedBridge implements AppBridge {
  readonly #recording: Recording;
  readonly #waitMs: number;
  readonly #listeners = new Set<(state: AppState) => void>();
  #view: RecordedView;
  /** Files of the active branch whose change was decided. */
  #decided = new Map<string, Decision>();
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(recording: Recording, waitMs = 900) {
    this.#recording = recording;
    this.#waitMs = waitMs;
    this.#view = recording.first;
  }

  get state(): AppState {
    return this.#view.state;
  }

  /** Stops the branch that is growing. */
  close(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#listeners.clear();
  }

  getState(): Promise<AppState> {
    return Promise.resolve(this.state);
  }

  onState(listener: (state: AppState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  listFiles(): Promise<FileList> {
    const files = Object.keys(this.#view.files).filter(
      (path) => this.#fileOf(path) !== null,
    );
    return Promise.resolve({ error: null, files });
  }

  readFile(path: string): Promise<FileContentResult> {
    return Promise.resolve(
      this.#fileOf(path) ?? { kind: "error", error: "file-failed" },
    );
  }

  readStep(stepId: string): Promise<StepContextResult> {
    const context = this.#recording.contexts[stepId];
    return Promise.resolve(
      context
        ? { kind: "context", context }
        : { kind: "error", error: "step-failed" },
    );
  }

  previewStep(
    stepId: string,
    changes: ItemChange[],
  ): Promise<StepPreviewResult> {
    return Promise.resolve(
      this.#isRecorded(stepId, changes)
        ? { kind: "preview", request: this.#recording.restart.preview }
        : { kind: "error", error: "step-failed" },
    );
  }

  restartFrom(
    stepId: string,
    changes: ItemChange[],
    confirmed: boolean,
  ): Promise<CommandResult> {
    if (
      !this.#isRecorded(stepId, changes) ||
      this.state.branches.length > 1 ||
      this.#timer !== null
    ) {
      return Promise.resolve(REFUSED);
    }
    if (this.#hasAccepted() && !confirmed) {
      return Promise.resolve({ error: "accepted-later" });
    }
    this.#grow(0);
    return Promise.resolve(DONE);
  }

  switchBranch(tipId: string, confirmed: boolean): Promise<CommandResult> {
    const views = [this.#recording.firstAgain, this.#recording.growing.at(-1)];
    const view = views.find(
      (one) => one && activeOf(one.state.branches)?.id === tipId,
    );
    if (!view || this.#timer !== null) return Promise.resolve(REFUSED);
    if (this.#hasAccepted() && !confirmed) {
      return Promise.resolve({ error: "accepted-elsewhere" });
    }
    this.#show(view);
    return Promise.resolve(DONE);
  }

  compareBranch(tipId: string): Promise<ComparisonResult> {
    const files = this.#recording.comparisons[tipId];
    return Promise.resolve(
      files
        ? { kind: "comparison", files }
        : { kind: "error", error: "branch-failed" },
    );
  }

  listChanges(): Promise<ChangeList> {
    const { error, changes } = this.#view.changes;
    return Promise.resolve({
      error,
      changes: changes.filter(({ path }) => !this.#decided.has(path)),
    });
  }

  decideBlock(
    path: string,
    blockId: string,
    decision: Decision,
  ): Promise<CommandResult> {
    return this.#decide(path, [blockId], decision);
  }

  acceptFile(path: string, blockIds: string[]): Promise<CommandResult> {
    return this.#decide(path, blockIds, "accept");
  }

  writeFile(): Promise<FileContentResult> {
    return Promise.resolve({ kind: "error", error: "write-failed" });
  }
  sendMessage(): Promise<CommandResult> {
    return Promise.resolve(REFUSED);
  }
  setApiKey(): Promise<CommandResult> {
    return Promise.resolve(REFUSED);
  }
  openFolder(): Promise<CommandResult> {
    return Promise.resolve(REFUSED);
  }
  useDiskFile(): Promise<CommandResult> {
    return Promise.resolve(REFUSED);
  }
  restartAgent(): Promise<void> {
    return Promise.resolve();
  }
  cancelTurn(): Promise<void> {
    return Promise.resolve();
  }
  startTest(): Promise<CommandResult> {
    return Promise.resolve(REFUSED);
  }
  cancelTest(): Promise<void> {
    return Promise.resolve();
  }
  answerClose(): Promise<void> {
    return Promise.resolve();
  }

  #isRecorded(stepId: string, changes: ItemChange[]): boolean {
    const { restart } = this.#recording;
    return (
      stepId === restart.stepId &&
      changes.length === restart.changes.length &&
      restart.changes.every((wanted) =>
        changes.some(
          ({ itemId, state }) =>
            itemId === wanted.itemId && state === wanted.state,
        ),
      )
    );
  }

  #hasAccepted(): boolean {
    return [...this.#decided.values()].includes("accept");
  }

  /** The recorded changes are new files of one block, as a test checks. */
  #decide(
    path: string,
    blockIds: string[],
    decision: Decision,
  ): Promise<CommandResult> {
    const change = this.#view.changes.changes.find((one) => one.path === path);
    const known = change?.blocks.map(({ id }) => id).join(" ");
    if (known !== blockIds.join(" ") || this.#decided.has(path)) {
      return Promise.resolve({ error: "block-changed" });
    }
    this.#decided.set(path, decision);
    return Promise.resolve(DONE);
  }

  /** `null` for a new file that was rejected: it is no longer there. */
  #fileOf(path: string) {
    if (this.#decided.get(path) === "reject") return null;
    return this.#view.files[path] ?? null;
  }

  #grow(index: number): void {
    const { growing } = this.#recording;
    const view = growing[index];
    if (!view) return;
    this.#timer =
      index + 1 < growing.length
        ? setTimeout(() => {
            this.#grow(index + 1);
          }, this.#waitMs)
        : null;
    this.#show(view);
  }

  #show(view: RecordedView): void {
    this.#view = view;
    this.#decided = new Map();
    for (const listener of this.#listeners) listener(view.state);
  }
}

function activeOf(branches: BranchSummary[]): BranchSummary | undefined {
  return branches.find(({ active }) => active);
}
