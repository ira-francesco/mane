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
      padding: 10px 14px 6px;
      font-weight: 600;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .empty {
      padding: 10px 14px;
    }
    button {
      position: relative;
      display: flex;
      gap: 8px;
      width: 100%;
      padding: 4px 14px 4px 36px;
      border: 0;
      background: none;
      text-align: left;
      cursor: pointer;
    }
    button:hover {
      background: var(--hover);
    }
    /* The thread that joins the steps of one message. */
    button::before {
      content: "";
      position: absolute;
      left: 18px;
      top: 0;
      bottom: 0;
      width: 2px;
      background: var(--strand);
    }
    button.first::before {
      top: 13px;
    }
    button.last::before {
      bottom: calc(100% - 13px);
    }
    button::after {
      content: "";
      position: absolute;
      left: 15px;
      top: 9px;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--edge);
    }
    li[aria-current] button {
      background: var(--thread-bg);
    }
    li[aria-current] button::after {
      left: 13px;
      top: 7px;
      width: 12px;
      height: 12px;
      background: var(--saffron);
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
      color: var(--muted);
      font-size: 12.5px;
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
