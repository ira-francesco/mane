import { NgTemplateOutlet } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
  signal,
} from "@angular/core";
import {
  isBlank,
  ITEM_CONTROLS,
  type CommandError,
  type ItemChange,
  type ItemTest as Test,
  type MistakeRule,
  type StepContext,
  type StepSummary,
} from "@mane/shared";
import { partText, settingsText, visibleLines } from "./request-text";
import { formatCost } from "./format-cost";
import { ItemTest } from "./item-test";
import { STRINGS } from "./strings";
import type { RecordedRestart } from "./workspace";
import { visibleText } from "./visible-text";

/** Not the id of an item: those are UUIDs. */
const SETTINGS = "settings";

type Item = StepContext["items"][number];

/**
 * What the model was given in one step, shown as text. The user can prepare
 * some changes: the step itself never changes.
 */
@Component({
  selector: "app-context-panel",
  imports: [NgTemplateOutlet, ItemTest],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h2 class="cut">
        {{ strings.givenAt }} {{ numberOf(context().stepId) }}
      </h2>
      <button
        class="btn bare"
        type="button"
        [attr.aria-label]="strings.closeContext"
        (click)="closed.emit()"
      >
        ×
      </button>
    </header>
    <p class="summary muted">
      @if (context().inputTokens; as tokens) {
        {{ format(tokens) }} {{ strings.inputTokens }}
        {{ strings.tokensNote }}
      } @else {
        {{ strings.noTokens }}
      }
      @if (cost(); as text) {
        {{ strings.stepCost }} {{ text }}.
      }
      <button
        class="link"
        type="button"
        [attr.aria-pressed]="rawOpen()"
        (click)="toggleRaw.emit()"
      >
        {{ strings.rawRequest }}
      </button>
    </p>
    <ul class="scroll">
      @for (item of items(); track item.id) {
        <li
          [class.new]="item.isNew"
          [class.off]="item.state === 'off'"
          [class.cause]="item.isCause"
        >
          <div
            class="row"
            [attr.data-strand]="item.tokens ?? ''"
            [attr.data-state]="
              (item.isNew ? 'new ' : '') +
              (item.isCause ? 'cause ' : '') +
              item.state
            "
          >
            <button
              type="button"
              class="item"
              [title]="item.source"
              [attr.aria-expanded]="open().has(item.id)"
              (click)="toggle(item.id)"
            >
              <span class="name cut">{{ item.name }}</span>
              <small class="cut">
                {{ item.note }}
                @if (item.change || item.state !== "on") {
                  <b>{{ strings.itemStates[item.state] }}</b>
                } @else if (item.isNew) {
                  <b>{{ strings.newItem }}</b>
                } @else if (item.enteredAtStep !== null) {
                  {{ strings.sinceStep }} {{ numberOf(item.enteredAtStep) }}
                }
              </small>
            </button>
            <span
              class="controls"
              [class.stay]="item.change || item.state === 'off'"
            >
              @if (item.canEdit && editing()?.id !== item.id) {
                <button
                  class="btn bare"
                  type="button"
                  [attr.aria-description]="item.label"
                  (click)="startEditing(item)"
                >
                  {{ strings.editItem }}
                </button>
              }
              @if (item.change) {
                <button
                  class="btn bare"
                  type="button"
                  [attr.aria-description]="item.label + ' ' + item.source"
                  (click)="undo(item.id)"
                >
                  {{ strings.undoItem }}
                </button>
              }
              @if (item.controls.canTurnOff) {
                <input
                  type="checkbox"
                  role="switch"
                  [attr.aria-label]="strings.giveToModel"
                  [title]="strings.giveToModel"
                  [attr.aria-description]="item.label + ' ' + item.source"
                  [checked]="item.state !== 'off'"
                  [disabled]="!item.canSwitch"
                  (change)="toggleGiven(item)"
                />
              }
            </span>
            @if (item.tokens !== null && !item.change) {
              <span class="tokens">~{{ format(item.tokens) }}</span>
            }
          </div>
          @if (item.left; as left) {
            <div class="traces" role="status">
              @if (left.model) {
                <p>{{ strings.traceModel }}</p>
              }
              @if (left.searches) {
                <p>{{ strings.traceSearches }} {{ left.searches }}</p>
              }
            </div>
          }
          @if (item.canTest || item.test) {
            <app-item-test
              [test]="item.test"
              [isOff]="item.canTest"
              [limits]="context().test"
              [line]="line()"
              [canTest]="canRestart()"
              [hasOtherChanges]="changes().size > 1"
              [recordedRule]="recorded()?.rule ?? null"
              [problem]="
                testProblem()?.itemId === item.id ? testProblem()!.error : null
              "
              (startTest)="startTest.emit({ itemId: item.id, rule: $event })"
              (cancelTest)="cancelTest.emit()"
              (addKey)="addKey.emit()"
            />
          }
          @if (editing()?.id === item.id) {
            <form (submit)="saveText($event, item)">
              <textarea
                class="field"
                rows="8"
                [attr.aria-label]="strings.editedText"
                [value]="editing()!.text"
                (input)="
                  editing.set({ id: item.id, text: $any($event.target).value })
                "
              ></textarea>
              <button
                class="btn main"
                type="submit"
                [disabled]="isBlank(editing()!.text)"
              >
                {{ strings.saveItem }}
              </button>
              <button class="btn" type="button" (click)="editing.set(null)">
                {{ strings.cancel }}
              </button>
            </form>
          } @else if (open().has(item.id)) {
            <ng-container
              *ngTemplateOutlet="
                content;
                context: { $implicit: shownText(item) }
              "
            />
          }
        </li>
      }
      <li>
        <div
          class="row"
          [attr.data-strand]="context().settingsTokens ?? ''"
          data-state=""
        >
          <button
            type="button"
            class="item"
            [attr.aria-expanded]="open().has(settings)"
            (click)="toggle(settings)"
          >
            <span class="name cut">{{ strings.settings }}</span>
            <small>{{ strings.sameInEveryStep }}</small>
          </button>
          @if (context().settingsTokens !== null) {
            <span class="tokens">~{{ format(context().settingsTokens!) }}</span>
          }
        </div>
        @if (open().has(settings)) {
          <ng-container
            *ngTemplateOutlet="content; context: { $implicit: settingsText() }"
          />
        }
      </li>
    </ul>
    @if (problem(); as code) {
      <div class="notice" role="alert">
        <p>{{ strings.errors[code] }}</p>
        @if (code === "accepted-later") {
          <button
            class="btn"
            type="button"
            [disabled]="!canRestart()"
            (click)="restart.emit(true)"
          >
            {{ strings.restartAnyway }}
          </button>
        } @else if (code === "key-missing") {
          <button class="btn" type="button" (click)="addKey.emit()">
            {{ strings.addKey }}
          </button>
        }
      </div>
    }
    @if (recordedNote(); as text) {
      <p class="recorded muted">{{ text }}</p>
    }
    <div class="pending">
      @if (changes().size > 0) {
        <span>{{ strings.pendingChanges }}: {{ changes().size }}</span>
        <button class="btn" type="button" (click)="resetChanges.emit()">
          {{ strings.resetChanges }}
        </button>
      }
      <button
        class="btn main"
        type="button"
        [title]="strings.restartNote"
        [disabled]="!canRestart() || !asRecorded()"
        (click)="restart.emit(false)"
      >
        {{ strings.restart }}
      </button>
    </div>
    <ng-template #content let-text>
      @if (text === "") {
        <p class="content">{{ strings.emptyItem }}</p>
      } @else {
        <div class="content"><span [textContent]="text"></span></div>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-height: 0;
    }
    header {
      display: flex;
      align-items: center;
      height: 40px;
      flex: none;
      padding: 0 var(--space-1) 0 var(--space-3);
    }
    h2 {
      flex: 1;
    }
    .summary {
      padding: 0 var(--space-3) var(--space-3);
      text-wrap: pretty;
    }
    .link {
      padding: 0;
      border: 0;
      background: none;
      color: var(--focus);
      text-decoration: underline;
      cursor: pointer;
    }
    .link[aria-pressed="true"] {
      font-weight: 700;
    }
    ul {
      flex: 1;
    }
    li {
      margin-bottom: var(--space-1);
      border-left: 4px solid var(--border-strong);
    }
    li.new {
      border-color: var(--focus);
    }
    li.off {
      border-left-style: dotted;
      border-color: var(--border-strong);
    }
    li.cause {
      border-color: var(--cause);
    }
    .row {
      display: flex;
      align-items: center;
      min-height: 40px;
      padding-right: var(--space-3);
    }
    .row:hover {
      background: var(--sunken);
    }
    /* Next to the other grey, orange would have too little contrast. */
    .cause .row:hover {
      background: none;
    }
    .item {
      flex: 1;
      min-width: 0;
      align-self: stretch;
      padding: var(--space-1) var(--space-2);
      border: 0;
      background: none;
      text-align: left;
      cursor: pointer;
    }
    .name,
    small {
      display: block;
    }
    small::first-letter {
      text-transform: uppercase;
    }
    .off .name {
      color: var(--text-muted);
      text-decoration: line-through;
    }
    small {
      color: var(--text-muted);
      font-size: 12px;
      line-height: 16px;
    }
    .traces p {
      margin: var(--space-1) var(--space-3) var(--space-2) var(--space-2);
      padding: var(--space-1) var(--space-2);
      border-radius: var(--radius-md);
      background: var(--warning-bg);
      color: var(--warning);
      font-size: 12px;
      line-height: 16px;
    }
    small b {
      color: var(--text);
      font-weight: 700;
    }
    .new:not(.off) small b {
      color: var(--focus);
    }
    .controls {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      opacity: 0;
    }
    .row:hover .controls,
    .row:focus-within .controls,
    .controls.stay {
      opacity: 1;
    }
    .tokens {
      min-width: 40px;
      color: var(--text-subtle);
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    [role="switch"] {
      position: relative;
      width: 28px;
      height: 16px;
      margin: 0;
      border: 2px solid var(--border-strong);
      border-radius: var(--radius-full);
      appearance: none;
      cursor: pointer;
    }
    [role="switch"]::after {
      content: "";
      position: absolute;
      left: 2px;
      top: 2px;
      width: 8px;
      height: 8px;
      border-radius: var(--radius-full);
      background: var(--border-strong);
      transition: left 0.12s;
    }
    [role="switch"]:checked {
      border-color: var(--focus);
      background: var(--focus);
    }
    [role="switch"]:checked::after {
      left: 14px;
      background: var(--surface);
    }
    form {
      padding: 0 var(--space-3) var(--space-3) var(--space-2);
    }
    form .btn {
      margin: var(--space-2) var(--space-2) 0 0;
    }
    textarea {
      display: block;
      width: 100%;
      padding: var(--space-2);
      resize: vertical;
      font: 12px/18px var(--mono);
      font-variant-ligatures: none;
    }
    .content {
      max-height: 260px;
      padding: 0 var(--space-3) var(--space-3) var(--space-2);
      overflow: auto;
      font: 12px/18px var(--mono);
      font-variant-ligatures: none;
    }
    .content span {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .recorded {
      flex: none;
      padding: var(--space-3) var(--space-3) 0;
      border-top: 1px solid var(--border);
      text-wrap: pretty;
    }
    .recorded + .pending {
      border-top: 0;
    }
    [role="switch"]:disabled {
      opacity: 0.55;
      cursor: default;
    }
    .pending {
      display: flex;
      flex: none;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: var(--space-2);
      padding: var(--space-3);
      border-top: 1px solid var(--border);
    }
    .pending span {
      flex: 1;
    }
    .notice {
      flex: none;
    }
  `,
})
export class ContextPanel {
  readonly context = input.required<StepContext>();
  readonly steps = input.required<StepSummary[]>();
  /** True while the whole request is shown elsewhere. */
  readonly rawOpen = input.required<boolean>();
  readonly toggleRaw = output();
  readonly closed = output();
  /** What the user changed in this step, by item id. */
  readonly changes = input.required<ReadonlyMap<string, ItemChange>>();
  /** `null` takes the item back to how it was sent. */
  readonly changeItem = output<{ itemId: string; change: ItemChange | null }>();
  readonly resetChanges = output();
  /** Nothing else is running: a test may start too. */
  readonly canRestart = input.required<boolean>();
  /** The tests of every step. */
  readonly tests = input.required<Test[]>();
  /** The line the user came from; empty without one. */
  readonly line = input.required<string>();
  /** Why a test did not start. */
  readonly testProblem = input.required<{
    itemId: string;
    error: CommandError;
  } | null>();
  readonly startTest = output<{ itemId: string; rule: MistakeRule }>();
  readonly cancelTest = output();
  /** The only way of starting again, in a recorded session. */
  readonly recorded = input<RecordedRestart | null>(null);
  /** Why it did not start again. */
  readonly problem = input.required<CommandError | null>();
  /** True if the user agreed to decide again what was accepted later. */
  readonly restart = output<boolean>();
  readonly addKey = output();
  /** The text being written. Left when another step is shown. */
  protected readonly editing = linkedSignal<
    string,
    { id: string; text: string } | null
  >({ source: () => this.context().stepId, computation: () => null });
  protected readonly isBlank = isBlank;
  protected readonly strings = STRINGS;
  protected readonly settings = SETTINGS;
  /** Items keep their id: one left open stays open in the next step. */
  protected readonly open = signal<ReadonlySet<string>>(new Set());
  protected readonly items = computed(() =>
    this.context().items.map((item) => {
      const test =
        this.tests().findLast(
          ({ stepId, itemId }) =>
            stepId === this.context().stepId && itemId === item.id,
        ) ?? null;
      // The names of these are ours: they say nothing to the user.
      const named = !["instruction", "user", "assistant"].includes(item.kind);
      const isNotice = item.source === "rejected-changes" && !named;
      const label = isNotice ? STRINGS.appNotice : STRINGS.itemKinds[item.kind];
      const source = named ? visibleText(item.source) : "";
      // The words of a search are not a path.
      const name =
        item.kind === "search" ? source : (source.split("/").at(-1) ?? "");
      return {
        ...item,
        label,
        source,
        name: name || label,
        note: named ? `${label},` : "",
        isNew: item.enteredAtStep === this.context().stepId,
        controls: ITEM_CONTROLS[item.kind],
        canEdit: ITEM_CONTROLS[item.kind].canEdit && !this.recorded(),
        canSwitch: this.#canSwitch(this.#changeId(item)),
        change: this.changes().get(this.#changeId(item)),
        /** As it would be sent now. */
        state: this.#stateOf(item),
        /** Switched off now, and shown once for a file read twice. */
        canTest:
          this.#hasTestLeft() &&
          item.id === this.#changeId(item) &&
          this.changes().get(item.id)?.state === "off",
        test,
        /** Shown by its last test: a new one starts from nothing. */
        isCause: test?.verdict === "probable-cause",
        /** What is left of it, shown once it is off. */
        left: this.#stateOf(item) === "off" ? this.#tracesOf(item) : null,
      };
    }),
  );
  /** What was prepared is what was recorded, if this is a recording. */
  protected readonly asRecorded = computed(() => {
    const recorded = this.recorded();
    return (
      !recorded ||
      (!recorded.done &&
        recorded.stepId === this.context().stepId &&
        recorded.changes.every(({ itemId }) => this.changes().has(itemId)))
    );
  });
  protected readonly recordedNote = computed(() => {
    const recorded = this.recorded();
    if (!recorded) return null;
    if (recorded.done) return STRINGS.recordedDone;
    const names = this.context()
      .items.filter(({ id }) => recorded.changes.some((c) => c.itemId === id))
      .map(({ source }) => visibleText(source.split("/").at(-1) ?? source));
    const step = `${STRINGS.recordedAtStep} ${String(this.numberOf(recorded.stepId))}`;
    return names.length === 0
      ? `${STRINGS.recordedElsewhere} ${String(this.numberOf(recorded.stepId))}.`
      : `${STRINGS.recordedRestart} ${names.join(", ")}, ${step}.`;
  });
  protected readonly cost = computed(() => {
    const { stepId } = this.context();
    const step = this.steps().find(({ id }) => id === stepId);
    return step && step.costUsd !== null ? formatCost(step.costUsd) : null;
  });
  protected readonly settingsText = computed(() =>
    visibleLines(settingsText(this.context().request)),
  );

  #canSwitch(changeId: string): boolean {
    const recorded = this.recorded();
    if (!recorded) return true;
    return (
      (!recorded.done || this.#hasTestLeft()) &&
      recorded.stepId === this.context().stepId &&
      recorded.changes.some(({ itemId }) => itemId === changeId)
    );
  }

  /** In a recorded session there is one test at most, and it is played once. */
  #hasTestLeft(): boolean {
    const recorded = this.recorded();
    return !recorded || (recorded.rule !== null && !recorded.tested);
  }

  protected toggle(id: string): void {
    this.open.update((open) => {
      const next = new Set(open);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /**
   * A file is switched as a whole, so all its reads share one change, kept
   * under the first of them.
   */
  #changeId(item: Item): string {
    if (item.kind !== "file") return item.id;
    const first = this.context().items.find(
      (one) => one.kind === "file" && one.source === item.source,
    );
    return first?.id ?? item.id;
  }

  #stateOf(item: Item): Item["state"] {
    return this.changes().get(this.#changeId(item))?.state ?? item.state;
  }

  /** Only the searches that are still given to the model count. */
  #tracesOf(item: Item): { model: boolean; searches: string } | null {
    if (!item.traces) return null;
    const { model, searches } = item.traces;
    const names = this.context()
      .items.filter(
        (one) => searches.includes(one.id) && this.#stateOf(one) !== "off",
      )
      .map((one) => visibleText(one.source));
    return model || names.length > 0
      ? { model, searches: names.join(", ") }
      : null;
  }

  /** The text as it is now. An item switched off still shows what it was. */
  #textOf(item: Item): string {
    const change = this.changes().get(item.id);
    return change?.state === "edited" ? change.text : this.#sentText(item);
  }

  #sentText(item: Item): string {
    return partText(this.context().request, item.path);
  }

  protected shownText(item: Item): string {
    return visibleLines(this.#textOf(item));
  }

  protected toggleGiven({ id: shownId }: Item): void {
    const item = this.context().items.find((one) => one.id === shownId);
    if (!item) return;
    const id = this.#changeId(item);
    const wasOff = item.state === "off";
    const isOff = this.#stateOf(item) === "off";
    // Back to how it was sent is not a change.
    const change = isOff === wasOff;
    this.changeItem.emit({
      itemId: id,
      change: change ? { itemId: id, state: isOff ? "on" : "off" } : null,
    });
  }

  protected undo(shownId: string): void {
    if (this.editing()?.id === shownId) this.editing.set(null);
    const item = this.context().items.find((one) => one.id === shownId);
    if (!item) return;
    this.changeItem.emit({ itemId: this.#changeId(item), change: null });
  }

  protected startEditing(item: Item): void {
    this.editing.set({ id: item.id, text: this.#textOf(item) });
  }

  protected saveText(event: Event, item: Item): void {
    event.preventDefault();
    const text = this.editing()?.text;
    if (text === undefined || isBlank(text)) return;
    // A text field gives back only simple line endings.
    const same = text === this.#sentText(item).replaceAll("\r\n", "\n");
    this.changeItem.emit({
      itemId: item.id,
      change: same ? null : { itemId: item.id, state: "edited", text },
    });
    this.editing.set(null);
  }

  protected numberOf(stepId: string): number {
    return this.steps().findIndex((step) => step.id === stepId) + 1;
  }

  protected format(tokens: number): string {
    return tokens.toLocaleString("en");
  }
}
