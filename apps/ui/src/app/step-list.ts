import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
} from "@angular/core";
import type { StepSummary } from "@mane/shared";
import { STRINGS } from "./strings";
import { visibleText } from "./visible-text";

/**
 * The conversation: the messages of the user and the steps of the agent. What
 * the model says is shown as text only.
 */
@Component({
  selector: "app-step-list",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol>
      @for (step of steps(); track step.id; let index = $index) {
        <li [attr.aria-current]="step.id === selected() ? 'step' : null">
          @if (step.prompt !== null) {
            <p class="prompt">{{ step.prompt }}</p>
          }
          <button
            type="button"
            [class.first]="step.prompt !== null"
            [class.last]="
              index === steps().length - 1 ||
              steps()[index + 1]?.prompt !== null
            "
            (click)="choose.emit(step.id)"
          >
            <span class="text">
              @for (entry of step.entries; track $index) {
                @if (entry.kind === "text") {
                  <span>{{ entry.text }}</span>
                } @else {
                  <span [title]="visible(entry.source)">
                    {{ strings.entries[entry.kind] }}
                    {{ visible(entry.source) }}
                  </span>
                }
              }
              @if (step.status !== "done" || step.entries.length === 0) {
                <span class="muted">{{ strings.stepStatus[step.status] }}</span>
              }
            </span>
            <small>
              <span class="hidden-label">{{ strings.step }}</span>
              {{ index + 1 }}
            </small>
          </button>
        </li>
      }
    </ol>
    @if (steps().length === 0) {
      <p class="empty muted">{{ strings.noSteps }}</p>
    }
  `,
  styles: `
    .prompt {
      padding: var(--space-3) var(--space-4) var(--space-1);
      font-weight: 700;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .empty {
      padding: var(--space-3) var(--space-4);
    }
    button {
      position: relative;
      display: flex;
      gap: var(--space-2);
      width: calc(100% - 2 * var(--space-2));
      margin: 0 var(--space-2);
      padding: var(--space-1) var(--space-2) var(--space-1) var(--space-6);
      border: 0;
      border-radius: var(--radius-md);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    button:hover {
      background: var(--sunken);
    }
    /* The thread that joins the steps of one message. */
    button::before {
      content: "";
      position: absolute;
      left: 11px;
      top: 0;
      bottom: 0;
      width: 2px;
      background: var(--border-strong);
    }
    button.first::before {
      top: 14px;
    }
    button.last::before {
      bottom: calc(100% - 14px);
    }
    button::after {
      content: "";
      position: absolute;
      left: 8px;
      top: 10px;
      width: 8px;
      height: 8px;
      border-radius: var(--radius-full);
      background: var(--border-strong);
    }
    li[aria-current] button {
      background: var(--selected-bg);
    }
    li[aria-current] button::after {
      left: 6px;
      top: 8px;
      width: 12px;
      height: 12px;
      background: var(--focus);
    }
    .text {
      flex: 1;
      min-width: 0;
    }
    .text > span {
      display: block;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .text > span[title] {
      white-space: normal;
    }
    small {
      color: var(--text-subtle);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class StepList {
  readonly steps = input.required<StepSummary[]>();
  /** The step to highlight and bring into view. */
  readonly selected = input<string | null>(null);
  /** The id of the step. */
  readonly choose = output<string>();
  protected readonly strings = STRINGS;
  protected readonly visible = visibleText;
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    afterRenderEffect(() => {
      if (this.selected() === null) return;
      this.#element
        .querySelector("li[aria-current]")
        ?.scrollIntoView({ block: "nearest" });
    });
  }
}
