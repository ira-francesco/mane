import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from "@angular/core";
import { APP_NAME, type AppState } from "@mane/shared";
import { BRAND } from "./brand";
import { KeySettings } from "./key-settings";
import { STRINGS } from "./strings";
import { strandPath, strandWidths } from "./strand-shapes";

/** Tokens of the example, so that the drawing says what the app would say. */
const EXAMPLE = [262, 17, 188, 607];
const HEIGHT = 240;

/** What the app is for, and what it needs. The key is not asked to look. */
@Component({
  selector: "app-first-start",
  imports: [KeySettings],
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
      <p class="muted">{{ strings.intro }}</p>
      <section>
        <h3>{{ strings.openTitle }}</h3>
        <p class="muted">{{ strings.openNote }}</p>
        <button
          class="btn main"
          type="button"
          [disabled]="!canOpen()"
          (click)="openFolder.emit()"
        >
          {{ opening() ? strings.opening : strings.openFolder }}
        </button>
      </section>
      <section>
        <h3>{{ strings.apiKeyLabel }}</h3>
        <p class="muted">{{ strings.keyNote }}</p>
        <app-key-settings [apiKey]="state().apiKey" />
      </section>
      <p class="muted" role="status">
        {{ strings.agentStatus[state().agent] }}
      </p>
    </main>
    <div class="example" aria-hidden="true">
      <code>new BehaviorSubject()</code>
      <svg viewBox="0 0 90 240" preserveAspectRatio="none">
        @for (strand of strands; track $index) {
          <path
            [class.new]="$index === 2"
            [attr.d]="strand.path"
            [attr.stroke-width]="strand.width"
          />
        }
      </svg>
      <ul>
        @for (name of strings.exampleItems; track name) {
          <li>{{ name }}</li>
        }
      </ul>
      <p class="muted">{{ strings.exampleNote }}</p>
    </div>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(300px, 1fr) minmax(320px, 1fr);
      gap: 56px;
      align-items: center;
      min-height: 0;
      padding: 20px 64px;
      overflow: auto;
      background: var(--panel);
      font-size: 14.5px;
      line-height: 20px;
    }
    h1 img {
      display: block;
    }
    h2 {
      margin-top: 24px;
      font-size: 32px;
      line-height: 36px;
      font-weight: 600;
      text-wrap: balance;
    }
    h2 + p {
      max-width: 60ch;
      margin: 8px 0 12px;
    }
    h3 {
      font-size: 16px;
      font-weight: 600;
    }
    section {
      max-width: 60ch;
      padding: 10px 0;
    }
    section p {
      text-wrap: pretty;
    }
    section .btn {
      margin-top: 10px;
    }
    app-key-settings {
      display: block;
      margin-top: 10px;
    }
    [role="status"] {
      margin-top: 8px;
    }
    .example {
      display: grid;
      grid-template: 240px auto / auto 90px 1fr;
      align-items: center;
    }
    code {
      padding: 6px 10px;
      background: var(--thread-bg);
      font: 13px/20px var(--mono);
      font-variant-ligatures: none;
    }
    svg {
      width: 100%;
      height: 100%;
    }
    path {
      fill: none;
      stroke: var(--strand);
    }
    path.new {
      stroke: var(--saffron);
    }
    ul {
      display: flex;
      flex-direction: column;
      justify-content: space-around;
      height: 100%;
      padding-left: 10px;
    }
    .example p {
      grid-column: 1 / -1;
      margin-top: 16px;
    }
    @media (max-width: 960px) {
      :host {
        grid-template-columns: 1fr;
        padding: 20px 32px;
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
  protected readonly appName = APP_NAME;
  protected readonly brand = BRAND;
  protected readonly strings = STRINGS;
  protected readonly strands = exampleStrands();
}

function exampleStrands(): { path: string; width: number }[] {
  const widths = strandWidths(EXAMPLE);
  let from = HEIGHT / 2 - widths.reduce((sum, width) => sum + width, 0) / 2;
  return widths.map((width, index) => {
    const start = from + width / 2;
    from += width;
    const end = (HEIGHT / EXAMPLE.length) * (index + 0.5);
    return { width, path: strandPath(start, end, 90) };
  });
}
