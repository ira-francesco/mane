import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from "@angular/core";
import type { ChangeBlock, Decision, FileChange } from "@mane/shared";
import { firstAddedLines } from "./line-text";
import { STRINGS } from "./strings";
import { hasHiddenText, visibleText } from "./visible-text";

/** The blocks of one file still to decide. Code is shown as text only. */
@Component({
  selector: "app-change-view",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (change().isNew) {
      <p>{{ strings.newFile }}</p>
    }
    @if (change().conflict) {
      <div role="alert">
        <p>
          {{
            change().leftOut ? strings.leftOutNotice : strings.conflictNotice
          }}
        </p>
        @if (confirming()) {
          <p>
            {{
              change().leftOut
                ? strings.confirmDropAgentFile
                : strings.confirmUseDiskFile
            }}
          </p>
          <button
            type="button"
            [disabled]="disabled()"
            (click)="useDisk.emit()"
          >
            {{ strings.confirmDrop }}
          </button>
          <button type="button" (click)="confirming.set(false)">
            {{ strings.cancel }}
          </button>
        } @else {
          <button type="button" (click)="confirming.set(true)">
            {{ change().leftOut ? strings.dropAgentFile : strings.useDiskFile }}
          </button>
        }
      </div>
    }
    @for (block of change().blocks; track block.id; let index = $index) {
      <section [attr.aria-label]="strings.line + ' ' + block.startLine">
        <header>
          <span>{{ strings.line }} {{ block.startLine }}</span>
          <button
            type="button"
            [disabled]="disabled() || change().conflict"
            (click)="decide.emit({ blockId: block.id, decision: 'accept' })"
          >
            {{ strings.accept }}
          </button>
          <button
            type="button"
            [disabled]="disabled()"
            (click)="decide.emit({ blockId: block.id, decision: 'reject' })"
          >
            {{ strings.reject }}
          </button>
        </header>
        @if (hasHidden(block)) {
          <p role="alert">{{ strings.hiddenCharacters }}</p>
        }
        <div class="lines">
          @for (line of block.before; track $index) {
            <div
              role="button"
              tabindex="0"
              [title]="strings.showOrigin"
              [attr.aria-pressed]="
                firstLine(index) - block.before.length + $index === chosenLine()
              "
              (click)="choose(firstLine(index) - block.before.length + $index)"
              (keydown.enter)="
                choose(firstLine(index) - block.before.length + $index)
              "
            >
              <span>{{ visible(line) }}</span>
            </div>
          }
          @for (line of block.removed; track $index) {
            <div class="removed">
              <span>- {{ visible(line) }}</span>
            </div>
          }
          @for (line of block.added; track $index) {
            <div
              class="added"
              role="button"
              tabindex="0"
              [title]="strings.showOrigin"
              [attr.aria-pressed]="firstLine(index) + $index === chosenLine()"
              (click)="choose(firstLine(index) + $index)"
              (keydown.enter)="choose(firstLine(index) + $index)"
            >
              <span>+ {{ visible(line) }}</span>
            </div>
          }
          @if (change().isNew && block.added.length === 0) {
            <div>{{ strings.emptyFile }}</div>
          }
          @for (line of block.after; track $index) {
            <div
              role="button"
              tabindex="0"
              [title]="strings.showOrigin"
              [attr.aria-pressed]="
                firstLine(index) + block.added.length + $index === chosenLine()
              "
              (click)="choose(firstLine(index) + block.added.length + $index)"
              (keydown.enter)="
                choose(firstLine(index) + block.added.length + $index)
              "
            >
              <span>{{ visible(line) }}</span>
            </div>
          }
        </div>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
      flex: 1;
      min-height: 0;
      overflow: auto;
    }
    p {
      padding: 0 0.5rem;
    }
    section {
      margin: 0 0.5rem 0.75rem;
      border: 1px solid #ccc;
    }
    header {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.25rem 0.5rem;
      background: #f4f4f4;
    }
    header span {
      flex: 1;
      font-size: 0.8rem;
    }
    .lines {
      overflow-x: auto;
      font-family: ui-monospace, Consolas, monospace;
      font-size: 0.85rem;
    }
    .lines div {
      padding: 0 0.5rem;
      min-height: 1.4em;
      white-space: nowrap;
    }
    /* Only the code keeps its spaces: the template around it must not. */
    .lines span {
      white-space: pre;
    }
    .removed {
      background: #ffe3e3;
    }
    .added {
      background: #e0f5e0;
    }
    .lines [role="button"] {
      cursor: pointer;
    }
    .lines [aria-pressed="true"] {
      background: #dbe7ff;
    }
  `,
})
export class ChangeView {
  readonly change = input.required<FileChange>();
  readonly disabled = input.required<boolean>();
  readonly decide = output<{ blockId: string; decision: Decision }>();
  readonly useDisk = output();
  /** The highlighted line of the working copy, from 1. */
  readonly chosenLine = input<number | null>(null);
  /** A line that was taken out is no longer there: it cannot be chosen. */
  readonly chooseLine = output<number>();
  protected readonly strings = STRINGS;
  protected readonly confirming = signal(false);
  protected readonly visible = visibleText;

  readonly #firstLines = computed(() => firstAddedLines(this.change().blocks));

  protected firstLine(block: number): number {
    return this.#firstLines()[block] ?? 1;
  }

  protected choose(line: number): void {
    // Selecting text to copy it is not a click.
    if (window.getSelection()?.isCollapsed === false) return;
    this.chooseLine.emit(line);
  }

  protected hasHidden(block: ChangeBlock): boolean {
    return hasHiddenText([
      ...block.before,
      ...block.removed,
      ...block.added,
      ...block.after,
    ]);
  }
}
