import {
  ChangeDetectionStrategy,
  Component,
  inject,
  output,
  signal,
} from "@angular/core";
import { apiKeySchema, type CommandError } from "@mane/shared";
import { APP_BRIDGE } from "./app-bridge";
import { STRINGS } from "./strings";

/** Where a new key is created. It opens in the browser of the user. */
const KEYS_PAGE = "https://platform.claude.com/keys/api-keys";

@Component({
  selector: "app-api-key-form",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form (submit)="submit($event, input)">
      <input
        #input
        type="password"
        autocomplete="off"
        spellcheck="false"
        [attr.aria-label]="strings.apiKeyLabel"
        [placeholder]="strings.apiKeyPlaceholder"
      />
      <button class="btn" type="submit" [disabled]="checking()">
        {{ checking() ? strings.checkingKey : strings.saveApiKey }}
      </button>
    </form>
    @if (problem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    <p class="muted">
      {{ strings.keyPrivacy }}
      <a [href]="keysPage" target="_blank" rel="noreferrer">{{
        strings.createKey
      }}</a>
    </p>
  `,
  styles: `
    form {
      display: flex;
      gap: 8px;
    }
    input {
      flex: 1;
      min-width: 0;
      height: 26px;
      padding: 0 8px;
      border: 1px solid var(--edge);
      border-radius: 3px;
      background: var(--raised);
    }
    p {
      margin-top: 8px;
      text-wrap: pretty;
    }
    .problem {
      color: var(--del);
    }
    a {
      color: inherit;
    }
  `,
})
export class ApiKeyForm {
  /** The key is in use. `problem` is what the user must know anyway. */
  readonly saved = output<CommandError | null>();
  protected readonly strings = STRINGS;
  protected readonly keysPage = KEYS_PAGE;
  protected readonly checking = signal(false);
  protected readonly problem = signal<string | null>(null);
  readonly #bridge = inject(APP_BRIDGE);

  protected async submit(event: Event, input: HTMLInputElement): Promise<void> {
    event.preventDefault();
    const key = apiKeySchema.safeParse(input.value);
    this.problem.set(key.success ? null : STRINGS.invalidApiKey);
    if (!key.success || this.checking()) return;
    // The window does not keep the key once it has handed it over.
    input.value = "";
    this.checking.set(true);
    try {
      const { error } = await this.#bridge.setApiKey(key.data);
      if (error === "key-rejected") this.problem.set(STRINGS.errors[error]);
      else this.saved.emit(error);
    } catch {
      // The error is not logged: it could contain the key.
      this.problem.set(STRINGS.bridgeError);
    } finally {
      this.checking.set(false);
    }
  }
}
