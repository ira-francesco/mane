import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from "@angular/core";
import {
  isBlank,
  type CommandError,
  type ItemTest as Test,
  type MistakeRule,
  type StepContext,
} from "@mane/shared";
import { formatCost } from "./format-cost";
import { STRINGS } from "./strings";
import { visibleText } from "./visible-text";

/**
 * Puts one item to the test: the rule, the cost before starting, then the
 * counts. The form is the confirmation: nothing is sent before its button.
 */
@Component({
  selector: "app-item-test",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (test(); as last) {
      <div class="result" role="status">
        <p class="title" [class.cause]="last.verdict === 'probable-cause'">
          {{ title(last) }}
        </p>
        @if (last.message !== "") {
          <p>{{ last.message }}</p>
        }
        @if (last.verdict; as verdict) {
          <p class="muted">{{ strings.verdictNotes[verdict] }}</p>
        }
        <dl>
          @for (row of rows(); track row.label) {
            <dt>{{ row.label }}</dt>
            <dd>{{ row.text }}</dd>
          }
        </dl>
        <p class="muted">
          {{ strings.mistakeWas[last.rule.mistakeIf] }}
          <code>{{ visible(last.rule.text) }}</code>
        </p>
        <p class="muted">{{ strings.testCost }} {{ cost(last.costUsd) }}.</p>
        @if (recordedRule()) {
          <p class="muted">{{ strings.recordedCounts }}</p>
        }
        @if (last.status === "pending") {
          <button class="btn" type="button" (click)="cancelTest.emit()">
            {{ strings.cancelTest }}
          </button>
        }
      </div>
    }
    @if (isOff() && test()?.status !== "pending") {
      @if (limits(); as most) {
        @if (open()) {
          <form #form (submit)="submit($event)">
            <p class="title">{{ strings.testQuestion }}</p>
            <fieldset>
              <legend>{{ strings.mistakeIs }}</legend>
              @for (kind of kinds; track kind) {
                <label>
                  <input
                    type="radio"
                    name="mistake-if"
                    [checked]="rule().mistakeIf === kind"
                    [disabled]="recordedRule() !== null"
                    (change)="mistakeIf.set(kind)"
                  />
                  {{ strings.mistakeIf[kind] }}
                </label>
              }
            </fieldset>
            <textarea
              #field
              class="field"
              rows="2"
              maxlength="10000"
              spellcheck="false"
              [attr.aria-label]="strings.mistakeText"
              [placeholder]="strings.mistakePlaceholder"
              [value]="rule().text"
              [readOnly]="recordedRule() !== null"
              (input)="text.set($any($event.target).value)"
            ></textarea>
            <p class="muted">
              @if (recordedRule()) {
                {{ strings.recordedTest }}
              } @else {
                {{ strings.upTo }} {{ most.requests }}
                {{ strings.requestsAbout }} {{ cost(most.costUsd) }}.
                {{ strings.testNote }}
              }
              @if (hasOtherChanges()) {
                {{ strings.testAlone }}
              }
            </p>
            <button
              class="btn main"
              type="submit"
              [disabled]="!canTest() || isBlank(rule().text)"
            >
              {{ strings.runTest }}
            </button>
            <button class="btn" type="button" (click)="open.set(false)">
              {{ strings.cancel }}
            </button>
          </form>
        } @else {
          <button
            class="btn"
            type="button"
            [disabled]="!canTest()"
            (click)="show()"
          >
            {{ test() ? strings.testAgain : strings.testItem }}
          </button>
        }
      } @else {
        <button class="btn" type="button" disabled>
          {{ strings.testItem }}
        </button>
        <p class="muted">{{ strings.noCodeToTest }}</p>
      }
    }
    @if (problem(); as code) {
      <div class="problem" role="alert">
        <p>{{ strings.errors[code] }}</p>
        @if (code === "key-missing") {
          <button class="btn" type="button" (click)="addKey.emit()">
            {{ strings.addKey }}
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-2);
      padding: var(--space-1) var(--space-3) var(--space-3) var(--space-2);
      font-size: 12px;
      line-height: 16px;
    }
    .result,
    form,
    .problem {
      align-self: stretch;
      padding: var(--space-3);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
    }
    .problem {
      background: var(--warning-bg);
      color: var(--warning);
    }
    .result > * + *,
    form > * + *,
    .problem > * + * {
      margin-top: var(--space-2);
    }
    .title {
      font-size: 14px;
      font-weight: 700;
      line-height: 20px;
    }
    .title.cause {
      width: fit-content;
      padding: 0 var(--space-2);
      border-radius: var(--radius-sm);
      background: var(--cause-bg);
      color: var(--cause-text);
    }
    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: var(--space-1) var(--space-3);
      margin: var(--space-2) 0 0;
      font-variant-numeric: tabular-nums;
    }
    dd {
      margin: 0;
    }
    code {
      font: 12px/16px var(--mono);
      font-variant-ligatures: none;
      overflow-wrap: anywhere;
    }
    fieldset {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-3);
      margin-inline: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: var(--space-1);
      padding: 0;
    }
    label {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      cursor: pointer;
    }
    [type="radio"] {
      margin: 0;
      accent-color: var(--focus);
    }
    textarea {
      display: block;
      width: 100%;
      padding: var(--space-2);
      resize: vertical;
      font: 12px/18px var(--mono);
      font-variant-ligatures: none;
    }
    form .btn {
      margin-right: var(--space-2);
    }
  `,
})
export class ItemTest {
  /** The last test of this item in this step. */
  readonly test = input.required<Test | null>();
  /** True if the user has just switched the item off. */
  readonly isOff = input.required<boolean>();
  /** `null` if the step wrote no code. */
  readonly limits = input.required<StepContext["test"]>();
  /** The line the user came from; empty without one. */
  readonly line = input.required<string>();
  readonly canTest = input.required<boolean>();
  /** The test looks only at this item. */
  readonly hasOtherChanges = input.required<boolean>();
  /** In a recorded session, the only rule that can be tested. */
  readonly recordedRule = input.required<MistakeRule | null>();
  /** Why the test did not start. */
  readonly problem = input.required<CommandError | null>();
  readonly startTest = output<MistakeRule>();
  readonly cancelTest = output();
  readonly addKey = output();

  protected readonly strings = STRINGS;
  protected readonly isBlank = isBlank;
  protected readonly cost = formatCost;
  protected readonly visible = visibleText;
  protected readonly kinds = ["present", "missing"] as const;
  protected readonly mistakeIf = signal<MistakeRule["mistakeIf"]>("present");
  /** Closed again once a test has started. */
  protected readonly open = linkedSignal({
    source: () => this.test()?.id,
    computation: () => false,
  });
  /** Leaving the line does not take away what is written here. */
  protected readonly text = linkedSignal<string, string>({
    source: this.line,
    computation: (line, previous) =>
      line === "" ? (previous?.value ?? "") : line,
  });
  protected readonly rule = computed<MistakeRule>(
    () =>
      this.recordedRule() ?? { text: this.text(), mistakeIf: this.mistakeIf() },
  );
  protected readonly rows = computed(() => {
    const test = this.test();
    if (!test) return [];
    return (["with", "without"] as const).map((group) => {
      const { mistake, unusable, "no-mistake": good } = test.counts[group];
      const answers = mistake + good + unusable;
      const left =
        unusable > 0 ? `, ${String(unusable)} ${STRINGS.withoutCode}` : "";
      return {
        label: STRINGS.testGroups[group],
        text:
          answers === 0
            ? STRINGS.notAsked
            : `${String(mistake)} ${STRINGS.of} ${String(answers)} ${STRINGS.hadMistake}${left}`,
      };
    });
  });

  readonly #injector = inject(Injector);
  protected readonly form = viewChild<ElementRef<HTMLElement>>("form");
  protected readonly field = viewChild<ElementRef<HTMLElement>>("field");

  /** The whole form in sight, with the button that spends money. */
  protected show(): void {
    this.open.set(true);
    afterNextRender(
      () => {
        this.field()?.nativeElement.focus({ preventScroll: true });
        this.form()?.nativeElement.scrollIntoView({ block: "nearest" });
      },
      { injector: this.#injector },
    );
  }

  protected title(test: Test): string {
    return test.verdict
      ? STRINGS.verdicts[test.verdict]
      : STRINGS.testStatus[test.status];
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (isBlank(this.rule().text)) return;
    this.startTest.emit(this.rule());
  }
}
