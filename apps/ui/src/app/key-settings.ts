import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  signal,
} from "@angular/core";
import type { AppState, CommandError } from "@mane/shared";
import { ApiKeyForm } from "./api-key-form";
import { STRINGS } from "./strings";

/** The state of the API key, and how to enter or replace it. */
@Component({
  selector: "app-key-settings",
  imports: [ApiKeyForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (apiKey() === "missing" || replacing() || saving()) {
      <app-api-key-form [(checking)]="saving" (saved)="onSaved($event)" />
      @if (replacing()) {
        <button class="btn" type="button" (click)="replacing.set(false)">
          {{ strings.cancel }}
        </button>
      }
    } @else {
      <p>
        {{
          apiKey() === "saved" ? strings.apiKeySaved : strings.apiKeyInMemory
        }}
      </p>
      @if (warning(); as code) {
        <p role="alert">{{ strings.errors[code] }}</p>
      }
      <button class="btn" type="button" (click)="replacing.set(true)">
        {{ strings.replaceApiKey }}
      </button>
    }
  `,
  styles: `
    .btn {
      margin-top: var(--space-2);
    }
    [role="alert"] {
      margin-top: var(--space-2);
    }
  `,
})
export class KeySettings {
  readonly apiKey = input.required<AppState["apiKey"]>();
  readonly saved = output();
  protected readonly strings = STRINGS;
  protected readonly replacing = signal(false);
  /** The state may change before the answer arrives. */
  protected readonly saving = signal(false);
  protected readonly warning = signal<CommandError | null>(null);

  protected onSaved(warning: CommandError | null): void {
    this.warning.set(warning);
    this.replacing.set(false);
    this.saved.emit();
  }
}
