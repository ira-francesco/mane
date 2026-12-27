import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from "@angular/core";
import {
  APP_NAME,
  type AppState,
  type ChangeList,
  type CommandError,
  type CommandResult,
  type ComparisonResult,
  type Decision,
  type FileChange,
  type FileContentResult,
  type ItemChange,
  type MistakeRule,
  type Project,
  type StepContextResult,
  type StepPreviewResult,
} from "@mane/shared";
import { APP_BRIDGE } from "./app-bridge";
import { BRAND } from "./brand";
import { BranchCompare } from "./branch-compare";
import { BranchList } from "./branch-list";
import { ChangeNotices } from "./change-notices";
import { CodeEditor, type Caret } from "./code-editor";
import { ContextPanel } from "./context-panel";
import { DraftSaver } from "./draft-saver";
import { FileTree } from "./file-tree";
import { formatCost } from "./format-cost";
import { KeySettings } from "./key-settings";
import {
  describeOrigin,
  lineEndings,
  linesOf,
  ownLines,
  placeBlocks,
  stepOf,
} from "./line-text";
import { requestText } from "./request-text";
import { ResizeHandle } from "./resize-handle";
import { StepList } from "./step-list";
import { Strands } from "./strands";
import { STRINGS } from "./strings";
import { hasHiddenText, visibleText } from "./visible-text";

interface OpenedFile {
  path: string;
  result: FileContentResult;
}

/** What can be done again in a recorded session. */
export interface RecordedRestart {
  stepId: string;
  changes: ItemChange[];
  /** The other branch is there: it cannot be made twice. */
  done: boolean;
  /** Of the recorded test of the same item; `null` if there is none. */
  rule: MistakeRule | null;
  /** The recorded test was played, or is being played. */
  tested: boolean;
}

/** The least time between two savings of what the user types. */
const SAVE_EVERY_MS = 500;

/**
 * An opened folder: files and conversation, the code, and what the model was
 * given. The last one takes space only for a line of the agent, or a step.
 */
@Component({
  selector: "app-workspace",
  imports: [
    BranchCompare,
    BranchList,
    ChangeNotices,
    CodeEditor,
    ContextPanel,
    FileTree,
    KeySettings,
    ResizeHandle,
    StepList,
    Strands,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    "[class.open]": "selectedStep() !== null",
    "[style.--left.px]": "leftWidth()",
    "[style.--right.px]": "rightWidth()",
  },
  template: `
    <aside class="left" id="side" [class.shown]="sideShown()">
      <header>
        <!-- Simplified for small sizes, and on its own ground: one for both themes. -->
        <img [src]="brand.smallMark" alt="" width="20" height="20" />
        <h1>{{ appName }}</h1>
        @if (recorded()) {
          <span class="cut recorded-name">{{ visible(project().name) }}</span>
        } @else {
          <button
            class="btn bare cut"
            type="button"
            [title]="strings.openAnother"
            [attr.aria-label]="
              visible(project().name) + ', ' + strings.openAnother
            "
            [disabled]="!canOpen()"
            (click)="leaveFolder()"
          >
            {{ opening() ? strings.opening : visible(project().name) }}
          </button>
          <span class="grow"></span>
          <button class="btn bare" type="button" popovertarget="settings">
            {{ strings.appSettings }}
          </button>
        }
      </header>
      <div
        #settings
        id="settings"
        popover
        [attr.aria-label]="strings.appSettings"
      >
        <h2>{{ strings.apiKeyLabel }}</h2>
        <app-key-settings
          [apiKey]="state().apiKey"
          (saved)="sendError.set(null); restartError.set(null)"
        />
        <h2>{{ strings.openedFolder }}</h2>
        <dl>
          <dt>{{ strings.copiedFiles }}</dt>
          <dd>{{ project().copiedFiles }}</dd>
          <dt>{{ strings.skippedItems }}</dt>
          <dd>{{ project().skippedItems }}</dd>
        </dl>
      </div>
      <section class="files scroll" [attr.aria-label]="strings.files">
        @if (listError(); as code) {
          <p class="notice" role="alert">{{ strings.errors[code] }}</p>
        }
        @for (id of [projectId()]; track id) {
          <app-file-tree
            [files]="files()"
            [changes]="changes()"
            [selected]="selected()"
            (openFile)="openFile($event)"
          />
        }
      </section>
      <section class="talk" [attr.aria-label]="strings.conversation">
        <app-step-list
          class="scroll"
          [steps]="steps()"
          [selected]="selectedStep()"
          (choose)="chooseStep($event)"
        />
        @if (branches().length > 1) {
          <app-branch-list
            [branches]="branches()"
            [disabled]="busy() || switching()"
            (choose)="switchBranch($event, false)"
            (compare)="compare($event)"
          />
        }
        @if (switchError(); as failed) {
          <div class="notice" role="alert">
            <p>{{ strings.errors[failed.error] }}</p>
            @if (failed.error === "accepted-elsewhere") {
              <button
                class="btn"
                type="button"
                [disabled]="busy() || switching()"
                (click)="switchBranch(failed.id, true)"
              >
                {{ strings.switchAnyway }}
              </button>
            }
          </div>
        }
        @if (turnProblem(); as text) {
          <p class="notice" role="alert">{{ text }}</p>
        }
        @if (sendError(); as code) {
          <div class="notice" role="alert">
            <p>{{ strings.errors[code] }}</p>
            @if (code === "key-missing") {
              <button class="btn" type="button" (click)="askKey()">
                {{ strings.addKey }}
              </button>
            }
          </div>
        }
        @if (!recorded()) {
          <form (submit)="send($event, message)">
            <textarea
              #message
              rows="2"
              [attr.aria-label]="strings.messageLabel"
              [placeholder]="strings.messagePlaceholder"
            ></textarea>
            <div>
              <span class="grow muted cut" role="log">{{ turnText() }}</span>
              @if (turn()?.status === "running") {
                <button class="btn" type="button" (click)="cancel()">
                  {{ strings.cancelTurn }}
                </button>
              } @else {
                <button class="btn main" type="submit" [disabled]="!canSend()">
                  {{ strings.send }}
                </button>
              }
            </div>
          </form>
        }
      </section>
    </aside>
    <app-resize-handle
      class="left-handle"
      panel="left"
      [label]="strings.resizeFiles"
      [(size)]="leftWidth"
    />

    <main>
      <div class="tabs">
        <button
          class="btn bare side-button"
          type="button"
          aria-controls="side"
          [attr.aria-expanded]="sideShown()"
          (click)="sideShown.set(!sideShown())"
        >
          {{ strings.files }}
        </button>
        <div class="tab-list scroll">
          @for (path of tabs(); track path) {
            <div
              class="tab"
              [class.on]="!comparison() && !rawRequest() && path === selected()"
            >
              <button
                type="button"
                [title]="visible(path)"
                [attr.aria-current]="
                  !rawRequest() && path === selected() ? 'true' : null
                "
                (click)="openFile(path)"
              >
                {{ tabName(path) }}
              </button>
              <button
                type="button"
                [attr.aria-label]="strings.close + ' ' + visible(path)"
                (click)="leaveTab(path)"
              >
                ×
              </button>
            </div>
          }
          @if (comparison(); as shown) {
            <div class="tab on">
              <button type="button" aria-current="true">
                {{ strings.comparing }} {{ shown.number }}
              </button>
              <button
                type="button"
                [attr.aria-label]="strings.closeComparison"
                (click)="comparison.set(null)"
              >
                ×
              </button>
            </div>
          }
          @if (rawRequest(); as raw) {
            <div class="tab on">
              <button type="button" aria-current="true">
                {{ raw.isPreview ? strings.previewOf : strings.rawRequestOf }}
                {{ raw.step }}
              </button>
              <button
                type="button"
                [attr.aria-label]="strings.closeRequest"
                (click)="rawOpen.set(false)"
              >
                ×
              </button>
            </div>
          }
        </div>
        @if (
          !comparison() &&
          !rawRequest() &&
          placed().length > 0 &&
          !change()?.conflict
        ) {
          <button
            class="btn accept-all"
            type="button"
            [disabled]="busy()"
            (click)="acceptAll()"
          >
            {{ strings.acceptAll }}
          </button>
        }
      </div>
      <div class="code">
        @if (comparison(); as shown) {
          @if (shown.result.kind === "comparison") {
            <app-branch-compare
              [files]="shown.result.files"
              [name]="strings.branch + ' ' + shown.number"
            />
          } @else {
            <p class="notice" role="alert">
              {{ strings.errors[shown.result.error] }}
            </p>
          }
        } @else if (rawRequest(); as raw) {
          @if (raw.error; as code) {
            <p class="notice" role="alert">{{ strings.errors[code] }}</p>
          } @else if (raw.text !== null) {
            <app-code-editor
              path="request.txt"
              [content]="raw.text"
              [wrap]="true"
              (caretMoved)="caret.set($event)"
              (language)="language.set($event)"
            />
          }
        } @else if (selected() !== null) {
          @if (saveError(); as code) {
            <div class="notice" role="alert">
              <p>{{ strings.errors[code] }}</p>
              <button
                class="btn main"
                type="button"
                [disabled]="locked()"
                (click)="saveAgain()"
              >
                {{ strings.tryAgain }}
              </button>
              <button
                class="btn"
                type="button"
                [disabled]="locked()"
                (click)="discardTyped()"
              >
                {{ strings.discardTyped }}
              </button>
            </div>
          }
          @if (cleaned()) {
            <p class="notice" role="alert">{{ strings.hiddenRemoved }}</p>
          }
          @if (reviewError(); as code) {
            <p class="notice" role="alert">{{ strings.errors[code] }}</p>
          }
          <!-- They speak of the folder of the user: a recorded session has none. -->
          @if (!recorded() && change(); as current) {
            @for (one of [current]; track one.path) {
              <app-change-notices
                [change]="one"
                [disabled]="busy()"
                (useDisk)="useDisk(one.path)"
              />
            }
          }
          @if (missing()) {
            <p class="empty muted">{{ strings.missingNow }}</p>
          }
          @if (opened(); as file) {
            @switch (file.result.kind) {
              @case ("text") {
                <app-code-editor
                  [path]="file.path"
                  [content]="file.result.content"
                  [blocks]="placed()"
                  [disabled]="busy()"
                  [canAccept]="!change()?.conflict"
                  [chosenLine]="chosenLine()"
                  [editable]="editable()"
                  [whyNot]="
                    recorded()
                      ? strings.recordedReadOnly
                      : hidden()
                        ? strings.readOnlyHidden
                        : strings.readOnlyNow
                  "
                  [typing]="typing()"
                  [ownLines]="own()"
                  (typed)="receiveTyped($event)"
                  (cleaned)="cleaned.set(true)"
                  (tabLeaves)="tabLeaves.set($event)"
                  (chooseLine)="chooseLine($event)"
                  (caretMoved)="caret.set($event)"
                  (language)="language.set($event)"
                  (chosenAt)="chosenAt.set($event)"
                  (decide)="decide(file.path, $event.blockId, $event.decision)"
                />
              }
              @case ("binary") {
                <p class="empty">{{ strings.binaryFile }}</p>
              }
              @case ("error") {
                <p class="notice" role="alert">
                  {{ strings.errors[file.result.error] }}
                </p>
              }
            }
          }
        } @else {
          <p class="empty muted">{{ strings.chooseFile }}</p>
        }
      </div>
      <footer>
        <span class="grow cut said" aria-live="polite">{{
          comparison() ? "" : caretText()
        }}</span>
        @if (!comparison() && fileInfo(); as info) {
          @if (!rawRequest() && !recorded()) {
            <span class="wide">{{
              hidden()
                ? strings.readOnlyHidden
                : tabLeaves()
                  ? strings.tabLeaves
                  : strings.tabWrites
            }}</span>
          }
          <span
            >{{ strings.lineShort }} {{ caret().line }},
            {{ strings.columnShort }} {{ caret().column }}</span
          >
          @if (info.endings) {
            <span class="wide">{{ info.endings }}</span>
          }
          <span class="wide">{{ language() }}</span>
        }
        @if (!recorded()) {
          <span
            class="agent"
            role="status"
            [class.running]="state().agent === 'running'"
            >{{ strings.agentStatus[state().agent] }}</span
          >
        }
      </footer>
    </main>

    @if (selectedStep() !== null) {
      <app-strands [from]="rawRequest() ? null : chosenAt()" [panel]="panel" />
    }
    <app-resize-handle
      class="right-handle"
      panel="right"
      [label]="strings.resizeContext"
      [(size)]="rightWidth"
    />
    <aside #panel class="given" [attr.aria-label]="strings.context">
      @if (context(); as result) {
        @if (result.kind === "context") {
          <app-context-panel
            [context]="result.context"
            [steps]="steps()"
            [rawOpen]="rawOpen()"
            (toggleRaw)="toggleRaw()"
            (closed)="closeContext()"
            [changes]="itemChanges()"
            (changeItem)="changeItem($event.itemId, $event.change)"
            (resetChanges)="setItemChanges(noChanges)"
            [canRestart]="canSend() && !busy() && !restarting() && !testing()"
            [tests]="state().tests"
            [line]="chosenText()"
            [testProblem]="testError()"
            (startTest)="startTest($event.itemId, $event.rule)"
            (cancelTest)="cancelTest()"
            [recorded]="recorded()"
            [problem]="restartError()"
            (restart)="restart($event)"
            (addKey)="askKey()"
          />
        } @else {
          <p class="notice" role="alert">{{ strings.errors[result.error] }}</p>
        }
      }
    </aside>
  `,
  styles: `
    :host {
      position: relative;
      display: grid;
      grid-template-rows: minmax(0, 1fr);
      grid-template-columns: var(--left) 5px minmax(0, 1fr);
      min-height: 0;
    }
    :host(.open) {
      grid-template-columns:
        var(--left) 5px minmax(0, 1fr) 72px
        5px var(--right);
    }
    :host(:not(.open)) :is(.right-handle, .given) {
      display: none;
    }
    aside,
    main {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
    }
    aside {
      background: var(--surface);
    }
    .left-handle {
      border-left: 1px solid var(--border);
    }
    .grow {
      flex: 1;
      min-width: 0;
    }

    .left > header {
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--space-1);
      height: 40px;
      padding: 0 var(--space-2) 0 var(--space-4);
    }
    header img {
      flex: none;
      margin-right: var(--space-1);
    }
    h1 {
      font-size: 16px;
    }
    .recorded-name {
      padding: 0 var(--space-2);
    }
    #settings {
      inset: 44px auto auto var(--space-3);
      width: 320px;
      margin: 0;
      padding: var(--space-4);
      border: 0;
      border-radius: var(--radius-lg);
      background: var(--raised);
      box-shadow: var(--shadow-md);
      color: var(--text);
    }
    h2 {
      margin-bottom: var(--space-2);
    }
    app-key-settings + h2 {
      margin-top: var(--space-4);
    }
    dl {
      display: grid;
      grid-template-columns: 1fr auto;
      margin: 0;
    }
    dd {
      margin: 0;
    }
    .files {
      flex: 1;
      padding-bottom: var(--space-2);
    }
    .talk {
      display: flex;
      flex: 1.35;
      flex-direction: column;
      min-height: 0;
      border-top: 1px solid var(--border);
    }
    app-step-list {
      flex: 1;
    }
    .talk .notice {
      flex: none;
      max-height: 40%;
      overflow: auto;
      border-top: 1px solid var(--border);
      border-bottom: 0;
      overflow-wrap: anywhere;
    }
    form {
      flex: none;
      margin: var(--space-2);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-lg);
      background: var(--sunken);
    }
    form:focus-within {
      outline: 2px solid transparent;
      box-shadow: var(--shadow-focus);
    }
    textarea {
      display: block;
      width: 100%;
      padding: var(--space-2) var(--space-3) 0;
      border: 0;
      outline: 0;
      background: none;
      resize: none;
    }
    form div {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
    }

    main {
      background: var(--surface);
    }
    .tabs {
      display: flex;
      flex: none;
      align-items: center;
      height: 40px;
      border-bottom: 1px solid var(--border);
      background: var(--sunken);
    }
    .side-button {
      display: none;
      margin: 0 var(--space-1);
    }
    .tab-list {
      display: flex;
      flex: 1;
      align-self: stretch;
      min-width: 0;
      overflow-y: hidden;
    }
    .tab {
      display: flex;
      flex: none;
      border-right: 1px solid var(--border);
      color: var(--text-muted);
    }
    .tab button {
      height: 100%;
      border: 0;
      background: none;
      white-space: pre;
      cursor: pointer;
    }
    .tab button:first-child {
      padding: 0 var(--space-1) 0 var(--space-3);
    }
    .tab button:last-child {
      width: 26px;
      padding: 0;
    }
    .tab button:hover {
      color: var(--text);
    }
    .tab.on {
      background: var(--surface);
      box-shadow: inset 0 2px 0 var(--text);
      color: var(--text);
    }
    /* The bar is already of the colour of a hovered button. */
    .tabs .btn:hover:enabled {
      background: var(--raised);
    }
    .accept-all {
      flex: none;
      margin: 0 var(--space-2);
    }
    .code {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-height: 0;
    }
    .empty {
      padding: var(--space-3);
    }
    footer {
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--space-4);
      height: 24px;
      padding: 0 var(--space-3);
      border-top: 1px solid var(--border);
      background: var(--sunken);
      color: var(--text-muted);
      font-size: 12px;
      white-space: nowrap;
    }
    .said {
      color: var(--text);
    }
    .agent.running::before {
      content: "";
      display: inline-block;
      width: 7px;
      height: 7px;
      margin-right: var(--space-2);
      border-radius: var(--radius-full);
      background: var(--focus);
    }

    /* Files and conversation open over the code. */
    @media (max-width: 960px) {
      :host {
        grid-template-columns: minmax(0, 1fr);
      }
      :host(.open) {
        grid-template-columns:
          minmax(0, 1fr) 44px
          5px min(var(--right), 45vw);
      }
      .side-button {
        display: block;
      }
      .left {
        display: none;
        position: absolute;
        inset: 40px auto 0 0;
        z-index: 4;
        width: 280px;
        background: var(--raised);
        box-shadow: var(--shadow-lg);
      }
      .left.shown {
        display: flex;
      }
      .left-handle,
      .wide {
        display: none;
      }
    }
  `,
})
export class Workspace {
  readonly project = input.required<Project>();
  readonly state = input.required<AppState>();
  readonly opening = input.required<boolean>();
  readonly canOpen = input.required<boolean>();
  /** Set for a recorded session, where little can be done. */
  readonly recorded = input<RecordedRestart | null>(null);
  /** Another folder. */
  readonly openFolder = output();
  protected readonly appName = APP_NAME;
  protected readonly brand = BRAND;
  protected readonly steps = computed(() => this.state().steps);
  protected readonly turn = computed(() => this.state().turn);
  /** Without a key it can be tried: the answer says what is missing. */
  protected readonly canSend = computed(() => this.state().agent === "running");
  protected readonly leftWidth = signal(272);
  protected readonly rightWidth = signal(304);
  /** Only for a small window, where the left panel is over the code. */
  protected readonly sideShown = signal(false);
  protected readonly caret = signal<Caret>({ line: 1, column: 1 });
  protected readonly language = signal("");
  /** Where the chosen line is on the screen. */
  protected readonly chosenAt = signal<number | null>(null);
  /** The open files, in the order they were opened. */
  protected readonly tabs = signal<string[]>([]);
  protected readonly sendError = signal<CommandError | null>(null);
  protected readonly restartError = signal<CommandError | null>(null);
  protected readonly restarting = signal(false);
  protected readonly testError = signal<{
    itemId: string;
    error: CommandError;
  } | null>(null);
  readonly #startingTest = signal(false);
  /** The files stay as they are: they can be written meanwhile. */
  protected readonly testing = computed(
    () =>
      this.#startingTest() ||
      this.state().tests.some(({ status }) => status === "pending"),
  );
  protected readonly branches = computed(() => this.state().branches);
  protected readonly switching = signal(false);
  protected readonly switchError = signal<{
    id: string;
    error: CommandError;
  } | null>(null);
  /** Shown in place of the code. */
  protected readonly comparison = signal<{
    number: number;
    result: ComparisonResult;
  } | null>(null);
  /** Changes when the agent may have changed some files; empty at first. */
  protected readonly revision = computed(() =>
    [
      ...this.steps()
        .filter((step) => step.status !== "pending")
        .map((step) => step.id),
      // A branch that did not start brings back the same steps.
      this.turn()?.status ?? "",
    ].join(" "),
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
  /** The chosen file is not in the copy, at this point of a turn. */
  protected readonly missing = computed(() => {
    const path = this.selected();
    return path !== null && !this.files().includes(path);
  });
  protected readonly changes = signal<FileChange[]>([]);
  /** The change of the selected file, if it has one. */
  protected readonly change = computed(() =>
    this.changes().find((change) => change.path === this.selected()),
  );
  /** Its blocks, once the text on the screen is the one they describe. */
  protected readonly placed = computed(() => {
    const file = this.opened();
    const change = this.change();
    if (!change || file?.path !== change.path || file.result.kind !== "text") {
      return [];
    }
    return placeBlocks(change.blocks, linesOf(file.result.content)) ?? [];
  });
  /** The line of the selected file whose origin is shown, from 1. */
  protected readonly chosenLine = signal<number | null>(null);
  readonly #origin = computed(() => this.#originOf(this.chosenLine()));
  /** What the chosen line says: the first idea of what the mistake is. */
  protected readonly chosenText = computed(() => {
    const line = this.chosenLine();
    const result = this.opened()?.result;
    if (line === null || result?.kind !== "text") return "";
    return (linesOf(result.content)[line - 1] ?? "").trim();
  });
  /** Who wrote the line of the caret. */
  protected readonly caretText = computed(() => {
    // While typing the origins are those of the text before.
    if (this.rawOpen() || this.typing()) return "";
    const { line } = this.caret();
    const origin = this.#originOf(line);
    if (!origin) return "";
    const text = describeOrigin(origin, this.steps());
    return text && `${STRINGS.line} ${String(line)}: ${text}`;
  });
  protected readonly fileInfo = computed(() => {
    if (this.rawRequest()) return { endings: "" };
    const result = this.opened()?.result;
    return result?.kind === "text"
      ? { endings: lineEndings(result.content) }
      : null;
  });
  /** How the last turn went, with what it cost. */
  protected readonly turnText = computed(() => {
    const turn = this.turn();
    if (!turn) return "";
    const steps = this.steps();
    const first = steps.findLastIndex((step) => step.prompt !== null);
    const cost = steps
      .slice(Math.max(0, first))
      .reduce((sum, step) => sum + (step.costUsd ?? 0), 0);
    const text = STRINGS.turn[turn.status];
    return cost > 0 ? `${text}, ${formatCost(cost)}` : text;
  });
  protected readonly turnProblem = computed(() => this.turn()?.message ?? "");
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
  /** What is typed is not in `opened` and `changes` yet. */
  protected readonly typing = signal(false);
  protected readonly saveError = signal<CommandError | null>(null);
  protected readonly cleaned = signal(false);
  protected readonly tabLeaves = signal(false);
  /** An action that needs everything saved is going on. */
  readonly #acting = signal(false);
  /** How many times the files are being read again. */
  readonly #refreshing = signal(0);
  /** Characters that are only spelled out on the screen: not to be saved so. */
  protected readonly hidden = computed(() => {
    const result = this.opened()?.result;
    return result?.kind === "text" && hasHiddenText(linesOf(result.content));
  });
  protected readonly own = computed(() => {
    const result = this.opened()?.result;
    return ownLines(result?.kind === "text" ? result.origins : []);
  });
  protected readonly deciding = signal(false);
  protected readonly busy = computed(
    () => this.deciding() || this.turn()?.status === "running",
  );
  /** The files may change under what is typed, or must be steady. */
  protected readonly locked = computed(
    () =>
      this.busy() ||
      this.switching() ||
      this.restarting() ||
      this.opening() ||
      this.#acting() ||
      this.#refreshing() > 0,
  );
  protected readonly editable = computed(
    () => !this.locked() && !this.hidden() && !this.recorded(),
  );
  readonly #saver = new DraftSaver({
    write: (path, before, text) => this.#bridge.writeFile(path, before, text),
    onSettled: (path, result) => this.#showSaved(path, result),
    onFailed: (error) => {
      this.saveError.set(error);
    },
    waitMs: SAVE_EVERY_MS,
  });
  protected readonly settings =
    viewChild.required<ElementRef<HTMLElement>>("settings");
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
      this.selectedStep();
      this.itemChanges();
      untracked(() => {
        this.restartError.set(null);
        this.testError.set(null);
      });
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
        // What was compared, or refused, may no longer be true.
        this.comparison.set(null);
        this.switchError.set(null);
        if (revision !== "") void this.#refresh(this.projectId());
      });
    });
  }

  protected receiveTyped(text: string): void {
    this.typing.set(true);
    this.saveError.set(null);
    this.cleaned.set(false);
    this.#saver.type(text);
  }

  /** Text, origins and blocks change together, or the marks would blink. */
  async #showSaved(path: string, result: FileContentResult): Promise<void> {
    const id = this.projectId();
    const shown = this.opened();
    let list: ChangeList | null = null;
    try {
      list = await this.#bridge.listChanges();
    } catch (error) {
      console.error(error);
      this.reviewError.set("review-failed");
    }
    // Something else was opened, or typed, in the meantime.
    if (id !== this.projectId() || shown !== this.opened()) return;
    if (this.#saver.hasMore) return;
    if (list) {
      this.changes.set(list.changes);
      this.reviewError.set(list.error);
    }
    this.#leaveLine();
    this.opened.set({ path, result });
    this.typing.set(false);
  }

  /** Does something once what was typed is saved. If it cannot be, nothing. */
  async #afterSaving(action: () => unknown): Promise<void> {
    if (!this.typing()) {
      await action();
      return;
    }
    if (this.#acting()) return;
    this.#acting.set(true);
    try {
      if (await this.#saver.flush()) await action();
    } finally {
      this.#acting.set(false);
    }
  }

  protected saveAgain(): void {
    this.saveError.set(null);
    void this.#afterSaving(() => undefined);
  }

  protected discardTyped(): void {
    const path = this.selected();
    this.saveError.set(null);
    this.typing.set(false);
    // Not the text of before: the editor must go back to what is in the file.
    this.opened.set(null);
    if (path !== null) void this.#read(path, this.projectId());
  }

  protected chooseLine(line: number): void {
    void this.#afterSaving(() => {
      this.chosenLine.set(line);
    });
  }

  protected toggleRaw(): void {
    void this.#afterSaving(() => {
      this.rawOpen.set(!this.rawOpen());
    });
  }

  protected leaveFolder(): void {
    void this.#afterSaving(() => {
      this.openFolder.emit();
    });
  }

  protected leaveTab(path: string): void {
    if (path !== this.selected()) {
      this.closeTab(path);
      return;
    }
    void this.#afterSaving(() => {
      this.closeTab(path);
    });
  }

  #originOf(line: number | null) {
    const result = this.opened()?.result;
    if (line === null || result?.kind !== "text") return null;
    // The empty line after the last one has no origin.
    return result.origins[line - 1] ?? null;
  }

  /** The name of the file, or its whole path if two tabs would look alike. */
  protected tabName(path: string): string {
    const nameOf = (one: string) => one.split("/").at(-1) ?? one;
    const alike = this.tabs().filter((one) => nameOf(one) === nameOf(path));
    return visibleText(alike.length > 1 ? path : nameOf(path));
  }

  protected closeTab(path: string): void {
    const index = this.tabs().indexOf(path);
    const left = this.tabs().filter((one) => one !== path);
    this.tabs.set(left);
    if (path !== this.selected()) return;
    const next = left[Math.min(index, left.length - 1)];
    if (next !== undefined) {
      this.#open(next);
      return;
    }
    this.#leaveLine();
    this.selected.set(null);
    this.opened.set(null);
  }

  protected closeContext(): void {
    this.rawOpen.set(false);
    this.chosenLine.set(null);
    this.#pickedStep.set(null);
  }

  /** Opens the settings on the field of the key. */
  protected askKey(): void {
    const settings = this.settings().nativeElement;
    settings.showPopover();
    settings.querySelector("input")?.focus();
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
    void this.#afterSaving(() => {
      this.#open(path);
    });
  }

  #open(path: string): void {
    this.comparison.set(null);
    this.rawOpen.set(false);
    if (path !== this.selected()) {
      this.#leaveLine();
      this.opened.set(null);
      this.reviewError.set(null);
      this.cleaned.set(false);
    }
    this.sideShown.set(false);
    if (!this.tabs().includes(path)) this.tabs.set([...this.tabs(), path]);
    this.selected.set(path);
    void this.#read(path, this.projectId());
  }

  protected async send(
    event: Event,
    textarea: HTMLTextAreaElement,
  ): Promise<void> {
    event.preventDefault();
    if (textarea.value.trim() === "" || !this.canSend()) return;
    this.sendError.set(null);
    await this.#afterSaving(() => this.#send(textarea));
  }

  async #send(textarea: HTMLTextAreaElement): Promise<void> {
    const message = textarea.value.trim();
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

  protected restart(confirmed: boolean): void {
    void this.#afterSaving(() => this.#restart(confirmed));
  }

  async #restart(confirmed: boolean): Promise<void> {
    const id = this.selectedStep();
    if (id === null) return;
    this.restarting.set(true);
    this.restartError.set(null);
    try {
      const changes = [...this.itemChanges().values()];
      const { error } = await this.#bridge.restartFrom(id, changes, confirmed);
      this.restartError.set(error);
      // Its step belongs to the branch that was left. The draft is kept, in
      // case the new branch does not start.
      if (error === null) this.closeContext();
    } catch (error) {
      console.error(error);
      this.restartError.set("agent-not-running");
    }
    this.restarting.set(false);
  }

  protected async startTest(itemId: string, rule: MistakeRule): Promise<void> {
    const id = this.selectedStep();
    if (id === null || this.testing()) return;
    this.#startingTest.set(true);
    this.testError.set(null);
    let error: CommandError | null;
    try {
      ({ error } = await this.#bridge.startTest(id, itemId, rule));
    } catch (failure) {
      console.error(failure);
      error = "agent-not-running";
    }
    this.#startingTest.set(false);
    // Another step may have been chosen while waiting.
    if (error !== null && id === this.selectedStep()) {
      this.testError.set({ itemId, error });
    }
  }

  protected cancelTest(): void {
    this.#bridge.cancelTest().catch((error: unknown) => {
      console.error(error);
      this.sendError.set("agent-not-running");
    });
  }

  protected switchBranch(id: string, confirmed: boolean): void {
    void this.#afterSaving(() => this.#switchBranch(id, confirmed));
  }

  async #switchBranch(id: string, confirmed: boolean): Promise<void> {
    this.switching.set(true);
    this.switchError.set(null);
    this.comparison.set(null);
    try {
      const { error } = await this.#bridge.switchBranch(id, confirmed);
      if (error === null) this.closeContext();
      else this.switchError.set({ id, error });
    } catch (error) {
      console.error(error);
      this.switchError.set({ id, error: "agent-not-running" });
    }
    this.switching.set(false);
  }

  protected compare(id: string): void {
    void this.#afterSaving(() => this.#compare(id));
  }

  async #compare(id: string): Promise<void> {
    const number = this.branches().findIndex((one) => one.id === id) + 1;
    this.sideShown.set(false);
    let result: ComparisonResult;
    try {
      result = await this.#bridge.compareBranch(id);
    } catch (error) {
      console.error(error);
      result = { kind: "error", error: "agent-not-running" };
    }
    this.comparison.set({ number, result });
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

  /** Exactly the blocks on the screen: if there are others, none is taken. */
  protected acceptAll(): void {
    void this.#afterSaving(async () => {
      const path = this.selected();
      const ids = this.placed().map(({ block }) => block.id);
      if (path === null || ids.length === 0) return;
      await this.#review(() => this.#bridge.acceptFile(path, ids));
    });
  }

  protected useDisk(path: string): void {
    void this.#afterSaving(() =>
      this.#review(() => this.#bridge.useDiskFile(path)),
    );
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
    this.#refreshing.update((count) => count + 1);
    try {
      await this.#readAll(id);
    } finally {
      this.#refreshing.update((count) => count - 1);
    }
  }

  async #readAll(id: string): Promise<void> {
    // Before asking: a list made during a turn may be old when it arrives.
    const running = this.turn()?.status === "running";
    try {
      const list = await this.#bridge.listFiles();
      if (id !== this.projectId()) return;
      this.files.set(list.files);
      this.listError.set(list.error);
      // Going back to an earlier step takes away the files created later. The
      // new branch may make them again: only at its end they are really gone.
      if (list.error === null && !running) {
        for (const path of this.tabs()) {
          if (!list.files.includes(path)) this.closeTab(path);
        }
      }
    } catch (error) {
      console.error(error);
      this.listError.set("files-failed");
    }
    await this.#readChanges(id);
    const path = this.selected();
    if (path === null) return;
    if (this.missing()) {
      this.#leaveLine();
      this.opened.set(null);
    } else await this.#read(path, id);
  }

  async #load(id: string): Promise<void> {
    this.files.set([]);
    this.listError.set(null);
    this.tabs.set([]);
    this.selected.set(null);
    this.opened.set(null);
    this.sendError.set(null);
    this.chosenLine.set(null);
    this.#pickedStep.set(null);
    this.#drafts.set(new Map());
    this.rawOpen.set(false);
    this.changes.set([]);
    this.reviewError.set(null);
    this.saveError.set(null);
    this.cleaned.set(false);
    this.typing.set(false);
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
    // What is typed is newer: it will be saved, or refused.
    if (this.typing()) return;
    // The same number may now be another line.
    const old = this.opened()?.result;
    if (
      old?.kind === "text" &&
      (result.kind !== "text" || result.content !== old.content)
    ) {
      this.#leaveLine();
    }
    if (result.kind === "text") this.#saver.open(path, result.content);
    this.opened.set({ path, result });
  }
}
