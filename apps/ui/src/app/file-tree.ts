import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from "@angular/core";
import { fileRows, type FileRow } from "./file-rows";

@Component({
  selector: "app-file-tree",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (row of rows(); track row.path) {
        <li>
          <button
            type="button"
            [style.padding-left.rem]="0.5 + row.depth"
            [attr.aria-expanded]="row.folder ? open().has(row.path) : null"
            [attr.aria-current]="row.path === selected() ? 'true' : null"
            (click)="choose(row)"
          >
            {{ row.folder ? (open().has(row.path) ? "▾" : "▸") : "" }}
            {{ row.name }}
          </button>
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    button {
      width: 100%;
      border: 0;
      background: none;
      font: inherit;
      text-align: left;
      white-space: nowrap;
      cursor: pointer;
    }
    button[aria-current="true"] {
      background: #dbe7ff;
    }
  `,
})
export class FileTree {
  readonly files = input.required<readonly string[]>();
  readonly selected = input<string | null>(null);
  readonly openFile = output<string>();
  protected readonly open = signal<ReadonlySet<string>>(new Set());
  protected readonly rows = computed(() => fileRows(this.files(), this.open()));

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
