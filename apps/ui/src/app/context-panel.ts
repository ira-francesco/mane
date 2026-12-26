import { NgTemplateOutlet } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from "@angular/core";
import type { StepContext, StepSummary } from "@mane/shared";
import { partText, settingsText, visibleLines } from "./request-text";
import { STRINGS } from "./strings";
import { visibleText } from "./visible-text";

/** Not the id of an item: those are UUIDs. */
const SETTINGS = "settings";

/** What the model was given in one step. Read only, and shown as text. */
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
              @if (item.enteredAtStep === context().stepId) {
                <mark>{{ strings.newItem }}</mark>
              } @else if (item.enteredAtStep !== null) {
                {{ strings.sinceStep }} {{ numberOf(item.enteredAtStep) }}
              }
              @if (item.tokens !== null) {
                ~{{ format(item.tokens) }}
              }
            </small>
          </button>
          @if (open().has(item.id)) {
            <ng-container
              *ngTemplateOutlet="
                content;
                context: { $implicit: textOf(item.path) }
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
    button[aria-pressed="true"],
    button[aria-expanded="true"] {
      background: #dbe7ff;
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

  protected textOf(path: StepContext["items"][number]["path"]): string {
    return visibleLines(partText(this.context().request, path));
  }

  protected numberOf(stepId: string): number {
    return this.steps().findIndex((step) => step.id === stepId) + 1;
  }

  protected format(tokens: number): string {
    return tokens.toLocaleString("en");
  }
}
