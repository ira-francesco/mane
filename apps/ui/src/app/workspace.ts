import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import type {
  CommandError,
  CommandResult,
  Decision,
  FileChange,
  FileContentResult,
  ItemChange,
  Project,
  StepContextResult,
  StepPreviewResult,
  StepSummary,
  Turn,
} from "@mane/shared";
import { APP_BRIDGE } from "./app-bridge";
import { ChangeView } from "./change-view";
import { CodeEditor } from "./code-editor";
import { ContextPanel } from "./context-panel";
import { FileTree } from "./file-tree";
import { describeOrigin, stepOf } from "./line-text";
import { requestText } from "./request-text";
import { StepList } from "./step-list";
import { STRINGS } from "./strings";
import { visibleText } from "./visible-text";

interface OpenedFile {
  path: string;
  result: FileContentResult;
}

/** The three panels of an opened folder. */
@Component({
  selector: "app-workspace",
  imports: [ChangeView, CodeEditor, ContextPanel, FileTree, StepList],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside>
      <section [attr.aria-label]="strings.files">
        <h2>{{ strings.files }}</h2>
        @if (listError(); as code) {
          <p role="alert">{{ strings.errors[code] }}</p>
        }
        @if (changes().length > 0) {
          <h3>{{ strings.toReview }} ({{ changes().length }})</h3>
          <ul [attr.aria-label]="strings.toReview">
            @for (change of changes(); track change.path) {
              <li>
                <button type="button" (click)="openFile(change.path)">
                  {{ visible(change.path) }}
                </button>
              </li>
            }
          </ul>
        }
        @for (id of [projectId()]; track id) {
          <app-file-tree
            [files]="files()"
            [selected]="selected()"
            (openFile)="openFile($event)"
          />
        }
      </section>
      <section [attr.aria-label]="strings.steps">
        <h2>{{ strings.steps }}</h2>
        <app-step-list
          [steps]="steps()"
          [selected]="selectedStep()"
          (choose)="chooseStep($event)"
        />
      </section>
    </aside>

    <main>
      <div class="code">
        @if (rawRequest(); as raw) {
          <header>
            <h2>
              {{ raw.isPreview ? strings.previewOf : strings.rawRequestOf }}
              {{ raw.step }}
            </h2>
            <button type="button" (click)="rawOpen.set(false)">
              {{ strings.closeRequest }}
            </button>
          </header>
          @if (raw.error; as code) {
            <p role="alert">{{ strings.errors[code] }}</p>
          } @else if (raw.text !== null) {
            <app-code-editor
              path="request.txt"
              [content]="raw.text"
              [wrap]="true"
            />
          }
        } @else if (selected(); as path) {
          <header>
            <h2>{{ visible(path) }}</h2>
            @if (change()) {
              <button
                type="button"
                [attr.aria-pressed]="!wholeFile()"
                (click)="wholeFile.set(false)"
              >
                {{ strings.changesView }}
              </button>
              <button
                type="button"
                [attr.aria-pressed]="wholeFile()"
                (click)="wholeFile.set(true)"
              >
                {{ strings.fileView }}
              </button>
            }
          </header>
          @if (reviewError(); as code) {
            <p role="alert">{{ strings.errors[code] }}</p>
          }
          @if (originText(); as text) {
            <p class="origin" aria-live="polite">
              {{ strings.line }} {{ chosenLine() }}: {{ text }}
            </p>
          }
          @if (change() && !wholeFile()) {
            @for (current of [change()!]; track current.path) {
              <app-change-view
                [change]="current"
                [disabled]="deciding() || turn()?.status === 'running'"
                (decide)="decide(current.path, $event.blockId, $event.decision)"
                (useDisk)="useDisk(current.path)"
                [chosenLine]="chosenLine()"
                (chooseLine)="chosenLine.set($event)"
              />
            }
          } @else if (opened(); as file) {
            @switch (file.result.kind) {
              @case ("text") {
                <app-code-editor
                  [path]="file.path"
                  [content]="file.result.content"
                  (chooseLine)="chosenLine.set($event)"
                />
              }
              @case ("binary") {
                <p>{{ strings.binaryFile }}</p>
              }
              @case ("error") {
                <p role="alert">{{ strings.errors[file.result.error] }}</p>
              }
            }
          }
        } @else {
          <p>{{ strings.chooseFile }}</p>
        }
      </div>
      @if (turn(); as current) {
        <p class="turn" role="log">
          {{ strings.turn[current.status] }} {{ current.message }}
        </p>
      }
      @if (sendError(); as code) {
        <p role="alert">{{ strings.errors[code] }}</p>
      }
      <form (submit)="send($event, message)">
        <textarea
          #message
          rows="3"
          [attr.aria-label]="strings.messageLabel"
          [placeholder]="strings.messagePlaceholder"
        ></textarea>
        @if (turn()?.status === "running") {
          <button type="button" (click)="cancel()">
            {{ strings.cancelTurn }}
          </button>
        } @else {
          <button type="submit" [disabled]="!canSend()">
            {{ strings.send }}
          </button>
        }
      </form>
    </main>

    <aside [attr.aria-label]="strings.context">
      <h2>{{ strings.context }}</h2>
      @if (context(); as result) {
        @if (result.kind === "context") {
          <app-context-panel
            [context]="result.context"
            [steps]="steps()"
            [rawOpen]="rawOpen()"
            (toggleRaw)="rawOpen.set(!rawOpen())"
            [changes]="itemChanges()"
            (changeItem)="changeItem($event.itemId, $event.change)"
            (resetChanges)="setItemChanges(noChanges)"
          />
        } @else {
          <p role="alert">{{ strings.errors[result.error] }}</p>
        }
      } @else if (selectedStep() === null) {
        <p>{{ strings.noContext }}</p>
      }
    </aside>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: 20rem minmax(0, 1fr) 22rem;
      min-height: 0;
      border-top: 1px solid #ccc;
    }
    h2 {
      margin: 0;
      padding: 0.5rem;
      font-size: 0.85rem;
    }
    p {
      padding: 0 0.5rem;
    }
    aside,
    main {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    aside:first-child {
      border-right: 1px solid #ccc;
    }
    aside:last-child {
      border-left: 1px solid #ccc;
    }
    section:first-child {
      flex: 1;
      min-height: 0;
      overflow: auto;
    }
    section:last-child {
      flex: 1;
      min-height: 0;
      overflow: auto;
      border-top: 1px solid #ccc;
    }
    h3 {
      margin: 0;
      padding: 0.25rem 0.5rem;
      font-size: 0.8rem;
    }
    ul {
      margin: 0 0 0.5rem;
      padding: 0 0 0.5rem;
      list-style: none;
      border-bottom: 1px solid #ccc;
    }
    li button {
      width: 100%;
      border: 0;
      background: none;
      font: inherit;
      text-align: left;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
    .origin {
      margin: 0;
      padding: 0.25rem 0.5rem;
      background: #f4f4f4;
      font-size: 0.85rem;
    }
    header {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    button[aria-pressed="true"] {
      background: #dbe7ff;
    }
    .code {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    form {
      display: flex;
      gap: 0.5rem;
      padding: 0.5rem;
      border-top: 1px solid #ccc;
    }
    textarea {
      flex: 1;
      resize: none;
      font: inherit;
    }
  `,
})
export class Workspace {
  readonly project = input.required<Project>();
  readonly steps = input.required<StepSummary[]>();
  readonly turn = input.required<Turn | null>();
  /** False while the agent cannot take a message. */
  readonly canSend = input.required<boolean>();
  protected readonly sendError = signal<CommandError | null>(null);
  /** Changes when the agent may have changed some files. */
  protected readonly revision = computed(
    () => this.steps().filter((step) => step.status !== "pending").length,
  );
  protected readonly strings = STRINGS;
  protected readonly visible = visibleText;
  protected readonly projectId = computed(() => this.project().id);
  protected readonly files = signal<string[]>([]);
  protected readonly listError = signal<keyof typeof STRINGS.errors | null>(
    null,
  );
  protected readonly selected = signal<string | null>(null);
  protected readonly opened = signal<OpenedFile | null>(null);
  protected readonly changes = signal<FileChange[]>([]);
  /** The change of the selected file, if it has one. */
  protected readonly change = computed(() =>
    this.changes().find((change) => change.path === this.selected()),
  );
  protected readonly wholeFile = signal(false);
  /** The line of the selected file whose origin is shown, from 1. */
  protected readonly chosenLine = signal<number | null>(null);
  readonly #origin = computed(() => {
    const line = this.chosenLine();
    const file = this.opened();
    if (line === null || file?.result.kind !== "text") return null;
    // The empty line after the last one has no origin.
    return file.result.origins[line - 1] ?? null;
  });
  protected readonly originText = computed(() => {
    const origin = this.#origin();
    return origin && describeOrigin(origin, this.steps());
  });
  /** The step chosen in the list, or left from the last line chosen. */
  readonly #pickedStep = signal<string | null>(null);
  protected readonly selectedStep = computed(() => {
    const origin = this.#origin();
    return origin ? stepOf(origin) : this.#pickedStep();
  });
  /** What the model was given in the selected step, once it is read. */
  protected readonly context = signal<StepContextResult | null>(null);
  protected readonly rawOpen = signal(false);
  protected readonly rawRequest = computed(() => {
    const result = this.context();
    if (!this.rawOpen() || result?.kind !== "context") return null;
    const { stepId, request } = result.context;
    const step = this.steps().findIndex(({ id }) => id === stepId) + 1;
    if (this.itemChanges().size === 0) {
      const text = requestText(request);
      return { step, isPreview: false, text, error: null };
    }
    const preview = this.preview();
    return {
      step,
      isPreview: true,
      // Nothing until it is ready: never the old request with this title.
      text: preview?.kind === "preview" ? requestText(preview.request) : null,
      error: preview?.kind === "error" ? preview.error : null,
    };
  });
  protected readonly noChanges: ReadonlyMap<string, ItemChange> = new Map();
  /** Changes prepared by the user, by step. Kept here only, never saved. */
  readonly #drafts = signal<
    ReadonlyMap<string, ReadonlyMap<string, ItemChange>>
  >(new Map());
  protected readonly itemChanges = computed(
    () => this.#drafts().get(this.selectedStep() ?? "") ?? this.noChanges,
  );
  /** The request with the changes, built by the agent like a real one. */
  protected readonly preview = signal<StepPreviewResult | null>(null);
  /** Changes also when the step ends: only then its tokens are known. */
  readonly #stepToRead = computed(() => {
    const id = this.selectedStep();
    const status = this.steps().find((step) => step.id === id)?.status;
    return id === null ? null : `${id} ${status ?? ""}`;
  });
  protected readonly deciding = signal(false);
  protected readonly reviewError = signal<CommandError | null>(null);
  readonly #bridge = inject(APP_BRIDGE);

  constructor() {
    effect(() => {
      const id = this.projectId();
      untracked(() => void this.#load(id));
    });
    effect(() => {
      const key = this.#stepToRead();
      untracked(() => void this.#readStep(key));
    });
    effect(() => {
      const id = this.selectedStep();
      const changes = this.itemChanges();
      const wanted = this.rawOpen() && changes.size > 0;
      untracked(() => {
        this.preview.set(null);
        if (wanted && id !== null) void this.#readPreview(id, changes);
      });
    });
    effect(() => {
      const revision = this.revision();
      untracked(() => {
        if (revision > 0) void this.#refresh(this.projectId());
      });
    });
  }

  protected chooseStep(id: string): void {
    this.chosenLine.set(null);
    this.#pickedStep.set(id);
  }

  protected changeItem(itemId: string, change: ItemChange | null): void {
    const changes = new Map(this.itemChanges());
    if (change) changes.set(itemId, change);
    else changes.delete(itemId);
    this.setItemChanges(changes);
  }

  protected setItemChanges(changes: ReadonlyMap<string, ItemChange>): void {
    const id = this.selectedStep();
    if (id === null) return;
    this.#drafts.update((drafts) => new Map(drafts).set(id, changes));
  }

  /** The line is no longer there, but its step stays on the screen. */
  #leaveLine(): void {
    this.#pickedStep.set(this.selectedStep());
    this.chosenLine.set(null);
  }

  protected openFile(path: string): void {
    this.rawOpen.set(false);
    if (path !== this.selected()) {
      this.#leaveLine();
      this.opened.set(null);
      this.wholeFile.set(false);
      this.reviewError.set(null);
    }
    this.selected.set(path);
    void this.#read(path, this.projectId());
  }

  protected async send(
    event: Event,
    textarea: HTMLTextAreaElement,
  ): Promise<void> {
    event.preventDefault();
    const message = textarea.value.trim();
    if (!message || !this.canSend()) return;
    this.sendError.set(null);
    try {
      const { error } = await this.#bridge.sendMessage(message);
      this.sendError.set(error);
      // Kept if it was not accepted, so it is not typed again.
      if (error === null) textarea.value = "";
    } catch (error) {
      console.error(error);
      this.sendError.set("agent-not-running");
    }
  }

  protected cancel(): void {
    this.#bridge.cancelTurn().catch((error: unknown) => {
      console.error(error);
      this.sendError.set("agent-not-running");
    });
  }

  protected decide(path: string, blockId: string, decision: Decision): void {
    void this.#review(() => this.#bridge.decideBlock(path, blockId, decision));
  }

  protected useDisk(path: string): void {
    void this.#review(() => this.#bridge.useDiskFile(path));
  }

  async #review(command: () => Promise<CommandResult>): Promise<void> {
    this.deciding.set(true);
    this.reviewError.set(null);
    let error: CommandError | null;
    try {
      error = (await command()).error;
    } catch (failure) {
      console.error(failure);
      error = "review-failed";
    }
    // Also after an error: what is on disk may be different now.
    await this.#refresh(this.projectId());
    this.reviewError.set(error);
    this.deciding.set(false);
  }

  async #readChanges(id: string): Promise<void> {
    try {
      const list = await this.#bridge.listChanges();
      if (id !== this.projectId()) return;
      this.changes.set(list.changes);
      if (list.error !== null) this.reviewError.set(list.error);
    } catch (error) {
      console.error(error);
      this.reviewError.set("review-failed");
    }
  }

  /** Reads the list and the open file again, without closing anything. */
  async #refresh(id: string): Promise<void> {
    try {
      const list = await this.#bridge.listFiles();
      if (id !== this.projectId()) return;
      this.files.set(list.files);
      this.listError.set(list.error);
    } catch (error) {
      console.error(error);
      this.listError.set("files-failed");
    }
    await this.#readChanges(id);
    const path = this.selected();
    if (path !== null) await this.#read(path, id);
  }

  async #load(id: string): Promise<void> {
    this.files.set([]);
    this.listError.set(null);
    this.selected.set(null);
    this.opened.set(null);
    this.chosenLine.set(null);
    this.#pickedStep.set(null);
    this.#drafts.set(new Map());
    this.rawOpen.set(false);
    this.changes.set([]);
    this.reviewError.set(null);
    try {
      const list = await this.#bridge.listFiles();
      // Another folder may have been opened while waiting.
      if (id !== this.projectId()) return;
      this.files.set(list.files);
      this.listError.set(list.error);
    } catch (error) {
      console.error(error);
      this.listError.set("files-failed");
    }
  }

  async #readStep(key: string | null): Promise<void> {
    const id = this.selectedStep();
    const shown = this.context();
    // The same step read again stays on the screen in the meantime.
    if (shown?.kind !== "context" || shown.context.stepId !== id) {
      this.context.set(null);
    }
    if (id === null) return;
    let result: StepContextResult;
    try {
      result = await this.#bridge.readStep(id);
    } catch (error) {
      console.error(error);
      result = { kind: "error", error: "step-failed" };
    }
    // Another step was chosen, or this one ended, while waiting.
    if (key === this.#stepToRead()) this.context.set(result);
  }

  async #readPreview(
    id: string,
    changes: ReadonlyMap<string, ItemChange>,
  ): Promise<void> {
    let result: StepPreviewResult;
    try {
      result = await this.#bridge.previewStep(id, [...changes.values()]);
    } catch (error) {
      console.error(error);
      result = { kind: "error", error: "step-failed" };
    }
    // Something else was changed, or chosen, while waiting.
    if (id !== this.selectedStep() || changes !== this.itemChanges()) return;
    this.preview.set(result);
  }

  async #read(path: string, id: string): Promise<void> {
    let result: FileContentResult;
    try {
      result = await this.#bridge.readFile(path);
    } catch (error) {
      console.error(error);
      result = { kind: "error", error: "file-failed" };
    }
    // A later click or another folder makes this answer old.
    if (id !== this.projectId() || path !== this.selected()) return;
    // The same number may now be another line.
    const old = this.opened()?.result;
    if (
      old?.kind === "text" &&
      (result.kind !== "text" || result.content !== old.content)
    ) {
      this.#leaveLine();
    }
    this.opened.set({ path, result });
  }
}
