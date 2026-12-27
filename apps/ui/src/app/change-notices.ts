import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from "@angular/core";
import type { FileChange } from "@mane/shared";
import { firstAddedLines } from "./line-text";
import { STRINGS } from "./strings";
import { hasHiddenText } from "./visible-text";

/** What to know about the changes of a file before deciding them. */
@Component({
  selector: "app-change-notices",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (change().isNew && !change().conflict) {
      <div class="notice">
        <p>{{ strings.newFile }}</p>
      </div>
    }
    @if (hiddenAt(); as lines) {
      <div class="notice" role="alert">
        <p>{{ strings.hiddenCharacters }} {{ lines }}</p>
      </div>
    }
    @if (change().conflict) {
      <div class="notice" role="alert">
        <p>
          {{
            change().leftOut ? strings.leftOutNotice : strings.conflictNotice
          }}
          @if (confirming()) {
            {{
              change().leftOut
                ? strings.confirmDropAgentFile
                : strings.confirmUseDiskFile
            }}
          }
        </p>
        @if (confirming()) {
          <button
            class="btn main"
            type="button"
            [disabled]="disabled()"
            (click)="useDisk.emit()"
          >
            {{ strings.confirmDrop }}
          </button>
          <button class="btn" type="button" (click)="confirming.set(false)">
            {{ strings.cancel }}
          </button>
        } @else {
          <button class="btn" type="button" (click)="confirming.set(true)">
            {{ change().leftOut ? strings.dropAgentFile : strings.useDiskFile }}
          </button>
        }
      </div>
    }
  `,
})
export class ChangeNotices {
  readonly change = input.required<FileChange>();
  readonly disabled = input.required<boolean>();
  readonly useDisk = output();
  protected readonly strings = STRINGS;
  protected readonly confirming = signal(false);

  /** The lines of the blocks with characters that are not drawn. */
  protected readonly hiddenAt = computed(() => {
    const { blocks } = this.change();
    const lines = firstAddedLines(blocks);
    return blocks
      .flatMap(({ removed, added }, index) =>
        hasHiddenText([...removed, ...added]) ? [String(lines[index])] : [],
      )
      .join(", ");
  });
}
