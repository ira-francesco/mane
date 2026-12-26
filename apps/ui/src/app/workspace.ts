import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import type { FileContentResult, Project } from "@mane/shared";
import { APP_BRIDGE } from "./app-bridge";
import { CodeEditor } from "./code-editor";
import { FileTree } from "./file-tree";
import { STRINGS } from "./strings";

interface OpenedFile {
  path: string;
  result: FileContentResult;
}

/** The three panels of an opened folder. */
@Component({
  selector: "app-workspace",
  imports: [CodeEditor, FileTree],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside>
      <section [attr.aria-label]="strings.files">
        <h2>{{ strings.files }}</h2>
        @if (listError(); as code) {
          <p role="alert">{{ strings.errors[code] }}</p>
        }
        @for (id of [projectId()]; track id) {
          <app-file-tree
            [files]="files()"
            [selected]="selected()"
            (openFile)="openFile($event)"
          />
        }
      </section>
      <section [attr.aria-label]="strings.steps">
        <h2>{{ strings.steps }}</h2>
        <p>{{ strings.noSteps }}</p>
      </section>
    </aside>

    <main>
      <div class="code">
        @if (opened(); as file) {
          <h2>{{ file.path }}</h2>
          @switch (file.result.kind) {
            @case ("text") {
              <app-code-editor
                [path]="file.path"
                [content]="file.result.content"
              />
            }
            @case ("binary") {
              <p>{{ strings.binaryFile }}</p>
            }
            @case ("error") {
              <p role="alert">{{ strings.errors[file.result.error] }}</p>
            }
          }
        } @else {
          <p>{{ strings.chooseFile }}</p>
        }
      </div>
      <form (submit)="$event.preventDefault()">
        <textarea
          rows="3"
          [attr.aria-label]="strings.messageLabel"
          [placeholder]="strings.messagePlaceholder"
        ></textarea>
        <button type="submit" disabled>{{ strings.send }}</button>
      </form>
    </main>

    <aside [attr.aria-label]="strings.context">
      <h2>{{ strings.context }}</h2>
      <p>{{ strings.noContext }}</p>
    </aside>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: 16rem minmax(0, 1fr) 16rem;
      min-height: 0;
      border-top: 1px solid #ccc;
    }
    h2 {
      margin: 0;
      padding: 0.5rem;
      font-size: 0.85rem;
    }
    p {
      padding: 0 0.5rem;
    }
    aside,
    main {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    aside:first-child {
      border-right: 1px solid #ccc;
    }
    aside:last-child {
      border-left: 1px solid #ccc;
    }
    section:first-child {
      flex: 1;
      min-height: 0;
      overflow: auto;
    }
    section:last-child {
      border-top: 1px solid #ccc;
    }
    .code {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    form {
      display: flex;
      gap: 0.5rem;
      padding: 0.5rem;
      border-top: 1px solid #ccc;
    }
    textarea {
      flex: 1;
      resize: none;
      font: inherit;
    }
  `,
})
export class Workspace {
  readonly project = input.required<Project>();
  protected readonly strings = STRINGS;
  protected readonly projectId = computed(() => this.project().id);
  protected readonly files = signal<string[]>([]);
  protected readonly listError = signal<keyof typeof STRINGS.errors | null>(
    null,
  );
  protected readonly selected = signal<string | null>(null);
  protected readonly opened = signal<OpenedFile | null>(null);
  readonly #bridge = inject(APP_BRIDGE);

  constructor() {
    effect(() => {
      const id = this.projectId();
      untracked(() => void this.#load(id));
    });
  }

  protected openFile(path: string): void {
    this.selected.set(path);
    void this.#read(path, this.projectId());
  }

  async #load(id: string): Promise<void> {
    this.files.set([]);
    this.listError.set(null);
    this.selected.set(null);
    this.opened.set(null);
    try {
      const list = await this.#bridge.listFiles();
      // Another folder may have been opened while waiting.
      if (id !== this.projectId()) return;
      this.files.set(list.files);
      this.listError.set(list.error);
    } catch (error) {
      console.error(error);
      this.listError.set("files-failed");
    }
  }

  async #read(path: string, id: string): Promise<void> {
    let result: FileContentResult;
    try {
      result = await this.#bridge.readFile(path);
    } catch (error) {
      console.error(error);
      result = { kind: "error", error: "file-failed" };
    }
    // A later click or another folder makes this answer old.
    if (id !== this.projectId() || path !== this.selected()) return;
    this.opened.set({ path, result });
  }
}
