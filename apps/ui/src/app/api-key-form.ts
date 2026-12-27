import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  model,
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
        class="field"
        #input
        type="password"
        autocomplete="off"
        spellcheck="false"
        [attr.aria-label]="strings.apiKeyLabel"
        [placeholder]="strings.apiKeyPlaceholder"
      />
      <button
        class="btn"
        type="submit"
        [class.main]="firstKey()"
        [disabled]="checking()"
      >
        {{ checking() ? strings.checkingKey : strings.saveApiKey }}
      </button>
    </form>
    @if (problem(); as text) {
      <p class="problem" role="alert">{{ text }}</p>
    }
    <p class="muted">
      {{ firstKey() ? strings.keyCost : strings.keyPrivacy }}
      <a [href]="keysPage" target="_blank" rel="noreferrer">{{
        strings.createKey
      }}</a>
    </p>
  `,
  styles: `
    form {
      display: flex;
      gap: var(--space-2);
    }
    input {
      flex: 1;
      min-width: 0;
      height: 28px;
      padding: 0 var(--space-2);
    }
    p {
      margin-top: var(--space-2);
      text-wrap: pretty;
    }
    .problem {
      color: var(--warning);
    }
  `,
})
export class ApiKeyForm {
  /** On the first screen: the main thing to do, with what it will cost. */
  readonly firstKey = input(false);
  /** Whoever shows the form keeps it until this is false again. */
  readonly checking = model(false);
  /** The key is in use. `problem` is what the user must know anyway. */
  readonly saved = output<CommandError | null>();
  protected readonly strings = STRINGS;
  protected readonly keysPage = KEYS_PAGE;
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
