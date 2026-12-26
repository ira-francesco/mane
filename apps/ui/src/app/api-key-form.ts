import {
  ChangeDetectionStrategy,
  Component,
  output,
  signal,
} from "@angular/core";
import { apiKeySchema } from "@mane/shared";
import { STRINGS } from "./strings";

@Component({
  selector: "app-api-key-form",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form (submit)="submit($event, input)">
      <label>
        {{ strings.apiKeyLabel }}
        <input #input type="password" autocomplete="off" spellcheck="false" />
      </label>
      <button type="submit">{{ strings.saveApiKey }}</button>
    </form>
    @if (invalid()) {
      <p role="alert">{{ strings.invalidApiKey }}</p>
    }
  `,
})
export class ApiKeyForm {
  readonly save = output<string>();
  protected readonly strings = STRINGS;
  protected readonly invalid = signal(false);

  protected submit(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    const key = apiKeySchema.safeParse(input.value);
    this.invalid.set(!key.success);
    if (!key.success) return;
    // The window does not keep the key once it has handed it over.
    input.value = "";
    this.save.emit(key.data);
  }
}
