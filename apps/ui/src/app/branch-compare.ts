import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  type ElementRef,
  input,
  linkedSignal,
  type OnDestroy,
  type OnInit,
  signal,
  viewChild,
} from "@angular/core";
import type { BranchDifference } from "@mane/shared";
import { followTheme, monaco, plainBrackets } from "./monaco";
import { visibleLines } from "./request-text";
import { STRINGS } from "./strings";
import { visibleText } from "./visible-text";

/**
 * The files that differ between two branches, side by side and read only: on
 * the left the active one, on the right the other.
 */
@Component({
  selector: "app-branch-compare",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (files().length === 0) {
      <p class="empty muted">{{ strings.noDifferences }}</p>
    } @else {
      <ul [attr.aria-label]="strings.comparedFiles">
        @for (file of files(); track file.path) {
          <li>
            <button
              type="button"
              [attr.aria-current]="file === shown() ? 'true' : null"
              (click)="chosen.set(file.path)"
            >
              {{ visible(file.path) }}
            </button>
          </li>
        }
      </ul>
      <div class="sides">
        <span
          >{{ strings.currentBranch }}
          @if (shown() && !shown()!.binary && shown()!.current === null) {
            ({{ strings.notThere }})
          }
        </span>
        <span
          >{{ name() }}
          @if (shown() && !shown()!.binary && shown()!.other === null) {
            ({{ strings.notThere }})
          }
        </span>
      </div>
      @if (shown()?.binary) {
        <p class="empty">{{ strings.binaryFile }}</p>
      }
    }
    <div #editor class="editor" [hidden]="!shown() || shown()!.binary"></div>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-height: 0;
    }
    ul {
      display: flex;
      flex: none;
      flex-wrap: wrap;
      gap: var(--space-1);
      padding: var(--space-2) var(--space-3);
      border-bottom: 1px solid var(--border);
    }
    button {
      padding: var(--space-half) var(--space-2);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      background: none;
      cursor: pointer;
    }
    button[aria-current] {
      background: var(--selected-bg);
      font-weight: 500;
    }
    .sides {
      display: grid;
      flex: none;
      grid-template-columns: 1fr 1fr;
      padding: var(--space-1) var(--space-3);
      color: var(--text-muted);
      font-size: 12px;
    }
    .sides span::first-letter {
      text-transform: uppercase;
    }
    .editor {
      flex: 1;
      min-height: 0;
    }
    .empty {
      padding: var(--space-3);
    }
  `,
})
export class BranchCompare implements OnInit, OnDestroy {
  readonly files = input.required<BranchDifference[]>();
  /** The name of the other branch. */
  readonly name = input.required<string>();
  protected readonly strings = STRINGS;
  protected readonly visible = visibleText;
  /** The path of the file on the screen; the first until another is chosen. */
  protected readonly chosen = linkedSignal<BranchDifference[], string | null>({
    source: () => this.files(),
    computation: (files) => files[0]?.path ?? null,
  });
  protected readonly shown = computed(
    () => this.files().find((file) => file.path === this.chosen()) ?? null,
  );
  protected readonly host =
    viewChild.required<ElementRef<HTMLElement>>("editor");
  #editor!: monaco.editor.IStandaloneDiffEditor;
  readonly #ready = signal(false);

  constructor() {
    effect(() => {
      if (this.#ready()) this.#show(this.shown());
    });
  }

  ngOnInit(): void {
    followTheme();
    const styles = getComputedStyle(document.documentElement);
    this.#editor = monaco.editor.createDiffEditor(this.host().nativeElement, {
      readOnly: true,
      originalEditable: false,
      automaticLayout: true,
      // Two columns also in a small window: that is what was asked for.
      useInlineViewWhenSpaceIsLimited: false,
      renderMarginRevertIcon: false,
      renderGutterMenu: false,
      ignoreTrimWhitespace: false,
      tabFocusMode: true,
      fontFamily: styles.getPropertyValue("--mono"),
      fontSize: 13,
      lineHeight: 20,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      overviewRulerLanes: 0,
      renderOverviewRuler: false,
      stickyScroll: { enabled: false },
      stopRenderingLineAfter: -1,
      ariaLabel: STRINGS.code,
    });
    this.#ready.set(true);
  }

  ngOnDestroy(): void {
    this.#dispose();
    this.#editor.dispose();
  }

  #dispose(): void {
    const models = this.#editor.getModel();
    this.#editor.setModel(null);
    models?.original.dispose();
    models?.modified.dispose();
  }

  #show(file: BranchDifference | null): void {
    this.#dispose();
    if (!file || file.binary) return;
    const model = (side: "current" | "other") =>
      plainBrackets(
        monaco.editor.createModel(
          // What is compared must look like what is in the file.
          visibleLines((file[side] ?? "").replace(/^\uFEFF/, "")),
          undefined,
          monaco.Uri.from({ scheme: side, path: `/${file.path}` }),
        ),
      );
    this.#editor.setModel({
      original: model("current"),
      modified: model("other"),
    });
  }
}
