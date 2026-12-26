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

/** The steps of the session. What the model says is shown as text only. */
@Component({
  selector: "app-step-list",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol>
      @for (step of steps(); track step.id; let index = $index) {
        <li
          [attr.aria-current]="step.id === selected() ? 'step' : null"
          (click)="choose.emit(step.id)"
        >
          @if (step.prompt !== null) {
            <p class="prompt">{{ step.prompt }}</p>
          }
          <!-- The click reaches the whole step; the button is for the keyboard. -->
          <button type="button" class="title">
            {{ strings.step }} {{ index + 1 }} ·
            {{ strings.stepStatus[step.status] }}
            @if (step.costUsd !== null) {
              · \${{ step.costUsd.toFixed(5) }}
            }
          </button>
          @for (entry of step.entries; track $index) {
            @if (entry.kind === "text") {
              <p>{{ entry.text }}</p>
            } @else {
              <p>{{ strings.entries[entry.kind] }} {{ entry.source }}</p>
            }
          }
        </li>
      }
    </ol>
    @if (steps().length === 0) {
      <p>{{ strings.noSteps }}</p>
    }
  `,
  styles: `
    ol {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      border-bottom: 1px solid #eee;
    }
    li[aria-current] {
      background: #dbe7ff;
    }
    p {
      margin: 0;
      padding: 0.15rem 0.5rem;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .prompt {
      font-weight: 600;
    }
    li {
      cursor: pointer;
    }
    .title {
      display: block;
      padding: 0.15rem 0.5rem;
      border: 0;
      background: none;
      font: inherit;
      text-align: left;
      cursor: pointer;
      color: #666;
      font-size: 0.8rem;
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
