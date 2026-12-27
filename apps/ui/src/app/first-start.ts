import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from "@angular/core";
import { APP_NAME, type AppState, type CommandError } from "@mane/shared";
import { ApiKeyForm } from "./api-key-form";
import { BRAND } from "./brand";
import { KeySettings } from "./key-settings";
import { STRINGS } from "./strings";
import { strandPath } from "./strand-shapes";

const HEIGHT = 240;
const WIDTH = 90;
/** Between two strands, where they leave the line. */
const GAP = 5;
/** Which of `exampleItems` led the agent astray. */
const CULPRIT = 2;

/** What the app is for, and the one thing to do next. */
@Component({
  selector: "app-first-start",
  imports: [ApiKeyForm, KeySettings],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <h1>
        <picture>
          <source
            [srcset]="brand.logoDark"
            media="(prefers-color-scheme: dark)"
          />
          <img [src]="brand.logo" [alt]="appName" width="148" height="40" />
        </picture>
      </h1>
      <h2>{{ strings.tagline }}</h2>
      <!-- Until the answer arrives: it may bring something to say. -->
      @if (state().apiKey === "missing" || savingKey()) {
        <app-api-key-form
          [firstKey]="true"
          [(checking)]="savingKey"
          (saved)="onKeySaved($event)"
        />
      } @else {
        <button
          #open
          class="btn main"
          type="button"
          [disabled]="!canOpen()"
          (click)="openFolder.emit()"
        >
          {{ opening() ? strings.opening : strings.openFolder }}
        </button>
        @if (keyWarning(); as code) {
          <p class="warning" role="alert">{{ strings.errors[code] }}</p>
        }
      }
      <button class="btn recorded" type="button" (click)="openRecorded.emit()">
        {{ strings.tryRecorded }}
      </button>
      <p class="muted">{{ strings.openNote }}</p>
    </main>
    <div class="example" aria-hidden="true">
      <code>return null;</code>
      <svg [attr.viewBox]="viewBox" preserveAspectRatio="none">
        @for (path of strands; track $index) {
          <path [class.cause]="$index === culprit" [attr.d]="path" />
        }
      </svg>
      <ul>
        @for (name of strings.exampleItems; track name) {
          <li>{{ name }}</li>
        }
      </ul>
    </div>
    @if (state().apiKey !== "missing" && !savingKey()) {
      <button
        class="btn bare settings-button"
        type="button"
        popovertarget="start-settings"
        [attr.aria-label]="strings.appSettings"
        [title]="strings.appSettings"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M1.5 5h6M11.5 5h3M1.5 11h3M8.5 11h6" />
          <circle cx="9.5" cy="5" r="2" />
          <circle cx="6.5" cy="11" r="2" />
        </svg>
      </button>
      <div id="start-settings" popover [attr.aria-label]="strings.appSettings">
        <h3>{{ strings.apiKeyLabel }}</h3>
        <app-key-settings
          [apiKey]="state().apiKey"
          (saved)="keyWarning.set(null)"
        />
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: grid;
      grid-template-columns: minmax(300px, 1fr) minmax(320px, 1fr);
      gap: var(--space-12);
      align-items: center;
      min-height: 0;
      padding: var(--space-12);
      overflow: auto;
      background: var(--surface);
    }
    h1 img {
      display: block;
    }
    h2 {
      margin: var(--space-6) 0;
      font-size: 32px;
      line-height: 36px;
      letter-spacing: -0.01em;
      text-wrap: balance;
    }
    main p,
    app-api-key-form {
      display: block;
      max-width: 48ch;
    }
    main p {
      margin-top: var(--space-3);
    }
    .recorded {
      display: block;
      margin-top: var(--space-3);
    }
    .warning {
      color: var(--warning);
    }
    .example {
      display: grid;
      grid-template: 240px / auto 90px 1fr;
      align-items: center;
    }
    code {
      padding: var(--space-2);
      border-radius: var(--radius-sm);
      background: var(--selected-bg);
      font: 13px/20px var(--mono);
      font-variant-ligatures: none;
    }
    .example svg {
      width: 100%;
      height: 100%;
    }
    .example path {
      fill: none;
      stroke: var(--border-strong);
      stroke-width: 2px;
    }
    /* An example, where the cause is known. See docs/design.md. */
    .example path.cause {
      stroke: var(--cause);
    }
    ul {
      display: flex;
      flex-direction: column;
      justify-content: space-around;
      height: 100%;
      padding-left: var(--space-2);
    }
    .settings-button {
      position: absolute;
      top: var(--space-3);
      right: var(--space-3);
      width: 28px;
      padding: 0;
    }
    .settings-button svg {
      display: block;
      width: 16px;
      height: 16px;
      margin: auto;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.4;
    }
    /* Under its button, wherever a notice has moved it. */
    #start-settings {
      position-area: bottom span-left;
      inset: auto;
      width: 320px;
      margin: var(--space-1) 0 0;
      padding: var(--space-4);
      border: 0;
      border-radius: var(--radius-lg);
      background: var(--raised);
      color: var(--text);
      box-shadow: var(--shadow-md);
    }
    h3 {
      margin-bottom: var(--space-2);
    }
    @media (max-width: 960px) {
      :host {
        grid-template-columns: 1fr;
        padding: var(--space-8);
      }
      .example {
        display: none;
      }
    }
  `,
})
export class FirstStart {
  readonly state = input.required<AppState>();
  readonly opening = input.required<boolean>();
  readonly canOpen = input.required<boolean>();
  readonly openFolder = output();
  readonly openRecorded = output();
  protected readonly appName = APP_NAME;
  protected readonly brand = BRAND;
  protected readonly strings = STRINGS;
  protected readonly strands = exampleStrands();
  protected readonly culprit = CULPRIT;
  protected readonly viewBox = `0 0 ${String(WIDTH)} ${String(HEIGHT)}`;
  protected readonly savingKey = signal(false);
  protected readonly keyWarning = signal<CommandError | null>(null);
  protected readonly open = viewChild<ElementRef<HTMLButtonElement>>("open");
  readonly #injector = inject(Injector);

  protected onKeySaved(warning: CommandError | null): void {
    this.keyWarning.set(warning);
    // The field is gone: the keyboard goes on from what took its place.
    afterNextRender(() => this.open()?.nativeElement.focus(), {
      injector: this.#injector,
    });
  }
}

function exampleStrands(): string[] {
  const { length } = STRINGS.exampleItems;
  return STRINGS.exampleItems.map((_, index) =>
    strandPath(
      HEIGHT / 2 + GAP * (index - (length - 1) / 2),
      (HEIGHT / length) * (index + 0.5),
      WIDTH,
    ),
  );
}
