import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
} from "@angular/core";
import type { FileChange } from "@mane/shared";
import { fileShape } from "./file-icons";
import { countLines, fileRows, foldersOf, type FileRow } from "./file-rows";
import { STRINGS } from "./strings";
import { visibleText } from "./visible-text";

/** The files of the project. What the agent changed is read beside the names. */
@Component({
  selector: "app-file-tree",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (row of rows(); track row.path) {
        <li>
          <button
            type="button"
            [style.padding-left.px]="10 + row.depth * 14"
            [title]="visible(row.path)"
            [attr.aria-expanded]="row.folder ? open().has(row.path) : null"
            [attr.aria-current]="row.path === selected() ? 'true' : null"
            (click)="choose(row)"
          >
            <svg class="arrow" viewBox="0 0 10 14" aria-hidden="true">
              @if (row.folder) {
                <path d="M3 3l4 4-4 4" />
              }
            </svg>
            @if (!row.folder && shape(row.name); as outline) {
              <svg class="type" viewBox="5 5 22 22" aria-hidden="true">
                <path [attr.d]="outline" />
              </svg>
            } @else {
              <svg viewBox="0 0 14 14" aria-hidden="true">
                @if (row.folder) {
                  <path d="M1.5 11.5v-9h4l1.5 2h5.5v7z" />
                } @else {
                  <path d="M3 1.5h5l3 3v8H3zM8 1.5v3h3" />
                }
              </svg>
            }
            <span class="name cut">{{ visible(row.name) }}</span>
            @if (counts().get(row.path); as count) {
              <span class="counts" [attr.aria-label]="describe(count)">
                @if (count.added > 0) {
                  <span class="added">+{{ count.added }}</span>
                }
                @if (count.removed > 0) {
                  <span class="removed">−{{ count.removed }}</span>
                }
                @if (count.added + count.removed === 0) {
                  <span class="added">{{ strings.newFileMark }}</span>
                }
              </span>
            }
          </button>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
      padding: 0 var(--space-2);
    }
    button {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      width: 100%;
      height: 24px;
      padding: 0 var(--space-2) 0 0;
      border: 0;
      border-radius: var(--radius-md);
      background: none;
      text-align: left;
      cursor: pointer;
    }
    button:hover {
      background: var(--sunken);
    }
    button[aria-current="true"] {
      background: var(--selected-bg);
    }
    svg {
      flex: none;
      width: 14px;
      height: 14px;
      fill: none;
      stroke: var(--text-muted);
      stroke-width: 1.4;
    }
    .type {
      fill: var(--text-muted);
      stroke: none;
      /* The widest shapes go a little over the edge. */
      overflow: visible;
    }
    .arrow {
      width: 10px;
      margin-right: calc(-1 * var(--space-1));
    }
    [aria-expanded="true"] .arrow {
      transform: rotate(90deg);
    }
    .name {
      flex: 1;
      min-width: 0;
      white-space: pre;
    }
    .counts {
      display: flex;
      gap: var(--space-1);
      font-variant-numeric: tabular-nums;
    }
    .added {
      color: var(--added);
    }
    .removed {
      color: var(--removed);
    }
  `,
})
export class FileTree {
  readonly files = input.required<readonly string[]>();
  readonly changes = input<readonly FileChange[]>([]);
  readonly selected = input<string | null>(null);
  readonly openFile = output<string>();
  protected readonly strings = STRINGS;
  protected readonly visible = visibleText;
  protected readonly shape = fileShape;
  protected readonly open = signal<ReadonlySet<string>>(new Set());
  protected readonly rows = computed(() => fileRows(this.files(), this.open()));
  protected readonly counts = computed(
    () => new Map(this.changes().map((one) => [one.path, countLines(one)])),
  );
  #shown = new Set<string>();

  constructor() {
    // A change must be seen when it arrives. A folder closed after that stays
    // closed.
    effect(() => {
      const changed = this.changes().map(({ path }) => path);
      const arrived = changed.filter((path) => !this.#shown.has(path));
      this.#shown = new Set(changed);
      if (arrived.length === 0) return;
      const open = new Set(untracked(this.open));
      for (const folder of arrived.flatMap(foldersOf)) open.add(folder);
      this.open.set(open);
    });
  }

  protected describe(count: { added: number; removed: number }): string {
    return `${String(count.added)} ${STRINGS.linesAdded}, ${String(count.removed)} ${STRINGS.linesRemoved}`;
  }

  protected choose(row: FileRow): void {
    if (!row.folder) {
      this.openFile.emit(row.path);
      return;
    }
    const open = new Set(this.open());
    if (!open.delete(row.path)) open.add(row.path);
    this.open.set(open);
  }
}
