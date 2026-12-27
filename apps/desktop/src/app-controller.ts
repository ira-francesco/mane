// What the window can do, and the state it sees. No Electron here.
import type {
  AppState,
  BranchSummary,
  ComparisonResult,
  ChangeList,
  Decision,
  CommandError,
  CommandResult,
  FileContentResult,
  FileList,
  ItemChange,
  ItemTest,
  MistakeRule,
  Project,
  StepContextResult,
  StepPreviewResult,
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
/** How long the question must be there before closing again means yes. */
const CLOSE_AGAIN_MS = 2000;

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
  #askedAt = 0;
  /** True only if the last list of changes was empty and is still valid. */
  #allDecided = false;
  #filesVersion = 0;
  #steps: StepSummary[] = [];
  #turn: Turn | null = null;
  #branches: BranchSummary[] = [];
  #tests: ItemTest[] = [];
  /** True from the request of a test until it ends. */
  #testing = false;
  /** True while the files of another branch are being brought back. */
  #switching = false;
  /** Set while a new branch starts: what to go back to if it does not. */
  #restart: { steps: StepSummary[]; from: number; shown: boolean } | null =
    null;
  readonly #agent: AgentSupervisor;
  readonly #options: AppControllerOptions;

  constructor(options: AppControllerOptions) {
    this.#options = options;
    this.#agent = new AgentSupervisor({
      spawn: options.spawnAgent,
      onStatus: (status) => {
        if (status === "crashed") {
          this.#stopTurn();
          this.#stopTest();
        }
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
      branches: this.#branches,
      turn: this.#turn,
      tests: this.#tests,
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
    const check = await this.#agent.request({
      type: "check-api-key",
      apiKey: key,
    });
    const result = check.type === "api-key-checked" ? check.result : "unknown";
    // The key already there, if any, stays.
    if (result === "rejected") return { error: "key-rejected" };
    const saved = await this.#options.keys.set(key);
    this.#sendKey();
    this.#publish();
    if (!saved) return { error: "key-not-saved" };
    // Without the network the key is kept, but the user is told.
    return { error: result === "valid" ? null : "key-not-checked" };
  }

  async openFolder(discardChanges: boolean): Promise<CommandResult> {
    if (this.#git === false) return { error: "git-missing" };
    // Two sessions would get mixed.
    if (this.#busy) return { error: "turn-running" };
    if (this.#testing) return { error: "test-running" };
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
      this.#forgetChanges();
      this.#steps = [];
      this.#branches = [];
      this.#tests = [];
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

  /** Only when the agent is not changing the files, like a decision. */
  async writeFile(
    path: string,
    before: string,
    text: string,
  ): Promise<FileContentResult> {
    if (!this.#project) return { kind: "error", error: "no-project" };
    if (this.#busy) return { kind: "error", error: "turn-running" };
    this.#forgetChanges();
    const reply = await this.#agent.request({
      type: "write-file",
      sessionId: this.#project.id,
      path,
      before,
      text,
    });
    this.#forgetChanges();
    return reply.type === "file-read"
      ? reply.file
      : { kind: "error", error: errorOf(reply, "write-failed") };
  }

  async readStep(stepId: string): Promise<StepContextResult> {
    if (!this.#project) return { kind: "error", error: "no-project" };
    const reply = await this.#agent.request({
      type: "read-step",
      sessionId: this.#project.id,
      stepId,
    });
    return reply.type === "step-read"
      ? { kind: "context", context: reply.context }
      : { kind: "error", error: errorOf(reply, "step-failed") };
  }

  async previewStep(
    stepId: string,
    changes: ItemChange[],
  ): Promise<StepPreviewResult> {
    if (!this.#project) return { kind: "error", error: "no-project" };
    const reply = await this.#agent.request({
      type: "preview-step",
      sessionId: this.#project.id,
      stepId,
      changes,
    });
    return reply.type === "step-previewed"
      ? { kind: "preview", request: reply.request }
      : { kind: "error", error: errorOf(reply, "step-failed") };
  }

  /** Why a turn or a test cannot start now, if there is a reason. */
  #turnRefusal(): CommandError | null {
    if (this.#options.keys.key === null) return "key-missing";
    if (this.#agent.status !== "running") return "agent-not-running";
    // They share the spending limits.
    if (this.#testing) return "test-running";
    return this.#busy ? "turn-running" : null;
  }

  sendMessage(message: string): CommandResult {
    if (!this.#project) return { error: "no-project" };
    const refusal = this.#turnRefusal();
    if (refusal !== null) return { error: refusal };
    this.#turn = { status: "running", message: "" };
    this.#forgetChanges();
    this.#publish();
    this.#agent.send({
      type: "send-message",
      sessionId: this.#project.id,
      message,
    });
    return { error: null };
  }

  async restartFrom(
    stepId: string,
    changes: ItemChange[],
    confirmed: boolean,
  ): Promise<CommandResult> {
    if (!this.#project) return { error: "no-project" };
    const refusal = this.#turnRefusal();
    if (refusal !== null) return { error: refusal };
    const from = this.#steps.findIndex((step) => step.id === stepId);
    if (from === -1) return { error: "step-failed" };

    // Running from now, so that nothing else starts. Shown once it is accepted.
    const before = this.#turn;
    const restart = { steps: this.#steps, from, shown: false };
    this.#turn = { status: "running", message: "" };
    this.#restart = restart;
    this.#forgetChanges();
    const reply = await this.#agent.request({
      type: "restart-from",
      sessionId: this.#project.id,
      stepId,
      changes,
      confirmed,
    });
    // It may already be over, or the agent may have stopped.
    const isCurrent = this.#restart === restart;
    if (reply.type === "restarting") {
      if (isCurrent) {
        this.#showRestart();
        this.#publish();
      }
      return { error: null };
    }
    if (isCurrent) {
      this.#restart = null;
      this.#turn = before;
      this.#publish();
    }
    return { error: errorOf(reply, "step-failed") };
  }

  /** The steps after the chosen one belong to the branch that is left. */
  #showRestart(): void {
    if (!this.#restart || this.#restart.shown) return;
    this.#restart.shown = true;
    this.#steps = this.#steps.slice(0, this.#restart.from);
  }

  /** Without a step that succeeded there is no new branch. */
  #settleRestart(): void {
    const restart = this.#restart;
    if (!restart) return;
    this.#restart = null;
    const added = restart.shown ? this.#steps.slice(restart.from) : [];
    if (!added.some((step) => step.status === "done")) {
      this.#steps = restart.steps;
    }
  }

  async switchBranch(
    tipId: string,
    confirmed: boolean,
  ): Promise<CommandResult> {
    if (!this.#project) return { error: "no-project" };
    if (this.#busy) return { error: "turn-running" };
    this.#switching = true;
    this.#forgetChanges();
    try {
      const reply = await this.#agent.request({
        type: "switch-branch",
        sessionId: this.#project.id,
        tipId,
        confirmed,
      });
      if (reply.type !== "branch-switched") {
        return { error: errorOf(reply, "branch-failed") };
      }
      this.#steps = reply.steps;
      this.#branches = reply.branches;
      // The last turn was of the branch that was left.
      this.#turn = null;
      this.#publish();
      return { error: null };
    } finally {
      this.#switching = false;
      this.#forgetChanges();
    }
  }

  async compareBranch(tipId: string): Promise<ComparisonResult> {
    if (!this.#project) return { kind: "error", error: "no-project" };
    const reply = await this.#agent.request({
      type: "compare-branch",
      sessionId: this.#project.id,
      tipId,
    });
    return reply.type === "branch-compared"
      ? { kind: "comparison", files: reply.files }
      : { kind: "error", error: errorOf(reply, "branch-failed") };
  }

  cancelTurn(): void {
    this.#agent.send({ type: "cancel-turn" });
  }

  async startTest(
    stepId: string,
    itemId: string,
    rule: MistakeRule,
  ): Promise<CommandResult> {
    if (!this.#project) return { error: "no-project" };
    const refusal = this.#turnRefusal();
    if (refusal !== null) return { error: refusal };
    this.#testing = true;
    const reply = await this.#agent.request({
      type: "start-test",
      sessionId: this.#project.id,
      stepId,
      itemId,
      rule,
    });
    if (reply.type !== "test-started") {
      this.#testing = false;
      return { error: errorOf(reply, "test-failed") };
    }
    // News of it may have come first: they are more recent.
    if (!this.#tests.some(({ id }) => id === reply.test.id)) {
      this.#showTest(reply.test);
      this.#publish();
    }
    return { error: null };
  }

  cancelTest(): void {
    this.#agent.send({ type: "cancel-test" });
  }

  #showTest(test: ItemTest): void {
    const index = this.#tests.findIndex(({ id }) => id === test.id);
    this.#tests =
      index === -1 ? [...this.#tests, test] : this.#tests.with(index, test);
    if (test.status !== "pending") this.#testing = false;
  }

  /** The agent is gone: its test cannot go on. */
  #stopTest(): void {
    const running = this.#tests.find(({ status }) => status === "pending");
    if (!running) return;
    this.#showTest({
      ...running,
      status: "failed",
      message: "The agent stopped during the test.",
    });
  }

  #receive(event: AgentEvent): void {
    // News of a session that is no longer open.
    if (event.sessionId !== this.#project?.id) return;
    if (event.type === "turn-ended") {
      this.#turn = event.turn;
      this.#branches = event.branches;
      this.#settleRestart();
      this.#forgetChanges();
    } else if (event.type === "test") {
      this.#showTest(event.test);
    } else {
      this.#showRestart();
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
    this.#forgetChanges();
    this.#turn = {
      status: "failed",
      message: "The agent stopped during the turn.",
    };
    this.#steps = this.#steps.map((step) =>
      step.status === "pending" ? { ...step, status: "failed" } : step,
    );
    this.#settleRestart();
  }

  /**
   * True if the window may close without asking. Known at once, because holding
   * a window back also interrupts a logout on macOS.
   */
  canClose(): boolean {
    // Insisting is a yes, or a broken page would trap the app. Not at once: a
    // double click is not an answer to a question that was not read yet.
    if (this.#closing === "asking") {
      return performance.now() - this.#askedAt >= CLOSE_AGAIN_MS;
    }
    return !this.#project || (this.#allDecided && !this.#turnRunning);
  }

  /** Looks for something to lose. If there is, or it is unknown, asks. */
  async requestClose(): Promise<boolean> {
    if (this.#closing === "checking") return false;
    if (this.canClose()) return true;
    if (this.#closing === "asking") return false;
    this.#closing = "checking";
    if (!this.#turnRunning) await this.#checkChanges();
    this.#closing = "no";
    // A turn may have started in the meantime.
    if (this.canClose()) return true;
    this.#closing = "asking";
    this.#askedAt = performance.now();
    this.#publish();
    return false;
  }

  /** The user keeps the window open, or the window is gone: ask again next time. */
  resetClose(): void {
    this.#closing = "no";
    this.#publish();
  }

  /** The files are being changed: nothing else may touch them. */
  get #busy(): boolean {
    return this.#turnRunning || this.#switching;
  }

  get #turnRunning(): boolean {
    return this.#turn?.status === "running";
  }

  /** Updates `#allDecided`, unless the agent takes too long to answer. */
  async #checkChanges(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, CLOSE_CHECK_MS);
    });
    try {
      await Promise.race([this.listChanges(), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The files of the working copy are changing: what was known is old. */
  #forgetChanges(): void {
    this.#allDecided = false;
    this.#filesVersion += 1;
  }

  async listChanges(): Promise<ChangeList> {
    if (!this.#project) return { error: "no-project", changes: [] };
    const version = this.#filesVersion;
    const reply = await this.#agent.request({
      type: "list-changes",
      sessionId: this.#project.id,
    });
    if (reply.type !== "changes-listed") {
      return { error: errorOf(reply, "review-failed"), changes: [] };
    }
    if (version === this.#filesVersion) {
      this.#allDecided = reply.changes.length === 0;
    }
    return { error: null, changes: reply.changes };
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

  acceptFile(path: string, blockIds: string[]): Promise<CommandResult> {
    return this.#review((sessionId) => ({
      type: "accept-file",
      sessionId,
      path,
      blockIds,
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
    if (this.#busy) return { error: "turn-running" };
    this.#forgetChanges();
    const reply = await this.#agent.request(request(this.#project.id));
    this.#forgetChanges();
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
