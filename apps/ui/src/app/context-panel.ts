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
  type ItemChange,
  type StepContext,
  type StepSummary,
} from "@mane/shared";
import { partText, settingsText, visibleLines } from "./request-text";
import { STRINGS } from "./strings";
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
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h3>{{ strings.step }} {{ numberOf(context().stepId) }}</h3>
      <button
        type="button"
        [attr.aria-pressed]="rawOpen()"
        (click)="toggleRaw.emit()"
      >
        {{ strings.rawRequest }}
      </button>
    </header>
    <p>
      @if (context().inputTokens; as tokens) {
        {{ strings.inputTokens }}: {{ format(tokens) }}.
        {{ strings.tokensNote }}
      } @else {
        {{ strings.noTokens }}
      }
    </p>
    @if (changes().size > 0) {
      <p class="pending">
        {{ strings.pendingChanges }}: {{ changes().size }}
        <button type="button" (click)="resetChanges.emit()">
          {{ strings.resetChanges }}
        </button>
      </p>
    }
    <ul>
      @for (item of items(); track item.id) {
        <li>
          <button
            type="button"
            class="item"
            [attr.aria-expanded]="open().has(item.id)"
            (click)="toggle(item.id)"
          >
            <strong>{{ item.label }}</strong>
            @if (item.source) {
              <span>{{ item.source }}</span>
            }
            <small>
              @if (item.change; as change) {
                <mark>{{ strings.itemStates[change.state] }}</mark>
              }
              @if (item.enteredAtStep === context().stepId) {
                <mark>{{ strings.newItem }}</mark>
              } @else if (item.enteredAtStep !== null) {
                {{ strings.sinceStep }} {{ numberOf(item.enteredAtStep) }}
              }
              @if (item.tokens !== null && !item.change) {
                ~{{ format(item.tokens) }}
              }
            </small>
          </button>
          @if (item.controls.canTurnOff || item.controls.canEdit) {
            <div class="controls">
              @if (item.controls.canTurnOff) {
                <label>
                  <input
                    type="checkbox"
                    role="switch"
                    [attr.aria-description]="item.label + ' ' + item.source"
                    [checked]="item.change?.state !== 'off'"
                    (change)="toggleGiven(item)"
                  />
                  {{ strings.giveToModel }}
                </label>
              }
              @if (item.controls.canEdit && editing()?.id !== item.id) {
                <button
                  type="button"
                  [attr.aria-description]="item.label"
                  (click)="startEditing(item)"
                >
                  {{ strings.editItem }}
                </button>
              }
              @if (item.change) {
                <button
                  type="button"
                  [attr.aria-description]="item.label + ' ' + item.source"
                  (click)="undo(item.id)"
                >
                  {{ strings.undoItem }}
                </button>
              }
            </div>
          }
          @if (editing()?.id === item.id) {
            <form (submit)="saveText($event, item)">
              <textarea
                rows="8"
                [attr.aria-label]="strings.editedText"
                [value]="editing()!.text"
                (input)="
                  editing.set({ id: item.id, text: $any($event.target).value })
                "
              ></textarea>
              <button type="submit" [disabled]="isBlank(editing()!.text)">
                {{ strings.saveItem }}
              </button>
              <button type="button" (click)="editing.set(null)">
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
        <button
          type="button"
          class="item"
          [attr.aria-expanded]="open().has(settings)"
          (click)="toggle(settings)"
        >
          <strong>{{ strings.settings }}</strong>
          <small>
            @if (context().settingsTokens !== null) {
              ~{{ format(context().settingsTokens!) }}
            }
          </small>
        </button>
        @if (open().has(settings)) {
          <ng-container
            *ngTemplateOutlet="content; context: { $implicit: settingsText() }"
          />
        }
      </li>
    </ul>
    <ng-template #content let-text>
      @if (text === "") {
        <p>{{ strings.emptyItem }}</p>
      } @else {
        <div class="content"><span [textContent]="text"></span></div>
      }
    </ng-template>
  `,
  styles: `
    :host {
      flex: 1;
      min-height: 0;
      overflow: auto;
    }
    header {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0 0.5rem;
    }
    h3 {
      flex: 1;
      margin: 0;
      font-size: 0.85rem;
    }
    p {
      margin: 0.25rem 0;
      padding: 0 0.5rem;
      font-size: 0.8rem;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      border-top: 1px solid #eee;
    }
    .item {
      width: 100%;
      display: flex;
      flex-wrap: wrap;
      gap: 0 0.5rem;
      padding: 0.35rem 0.5rem;
      border: 0;
      background: none;
      font: inherit;
      font-size: 0.85rem;
      text-align: left;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
    small {
      margin-left: auto;
      color: #555;
    }
    mark {
      margin-right: 0.25rem;
      padding: 0 0.2rem;
    }
    button[aria-pressed="true"],
    button[aria-expanded="true"] {
      background: #dbe7ff;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0 0.5rem 0.35rem;
      font-size: 0.8rem;
    }
    .pending {
      background: #fff6d6;
    }
    form {
      padding: 0 0.5rem 0.5rem;
    }
    textarea {
      box-sizing: border-box;
      width: 100%;
      resize: vertical;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 0.8rem;
    }
    .content {
      max-height: 24rem;
      overflow: auto;
      padding: 0.35rem 0.5rem;
      background: #f8f8f8;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 0.8rem;
    }
    .content span {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  `,
})
export class ContextPanel {
  readonly context = input.required<StepContext>();
  readonly steps = input.required<StepSummary[]>();
  /** True while the whole request is shown elsewhere. */
  readonly rawOpen = input.required<boolean>();
  readonly toggleRaw = output();
  /** What the user changed in this step, by item id. */
  readonly changes = input.required<ReadonlyMap<string, ItemChange>>();
  /** `null` takes the item back to how it was sent. */
  readonly changeItem = output<{ itemId: string; change: ItemChange | null }>();
  readonly resetChanges = output();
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
      // The names of these are ours: they say nothing to the user.
      const named = !["instruction", "user", "assistant"].includes(item.kind);
      const isNotice = item.source === "rejected-changes" && !named;
      return {
        ...item,
        label: isNotice ? STRINGS.appNotice : STRINGS.itemKinds[item.kind],
        source: named ? visibleText(item.source) : "",
        controls: ITEM_CONTROLS[item.kind],
        change: this.changes().get(item.id),
      };
    }),
  );
  protected readonly settingsText = computed(() =>
    visibleLines(settingsText(this.context().request)),
  );

  protected toggle(id: string): void {
    this.open.update((open) => {
      const next = new Set(open);
      if (!next.delete(id)) next.add(id);
      return next;
    });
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

  protected toggleGiven({ id }: Item): void {
    const isOff = this.changes().get(id)?.state === "off";
    this.changeItem.emit({
      itemId: id,
      change: isOff ? null : { itemId: id, state: "off" },
    });
  }

  protected undo(itemId: string): void {
    if (this.editing()?.id === itemId) this.editing.set(null);
    this.changeItem.emit({ itemId, change: null });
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
