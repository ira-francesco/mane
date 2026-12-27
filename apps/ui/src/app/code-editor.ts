import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  type ElementRef,
  input,
  type OnDestroy,
  type OnInit,
  output,
  signal,
  viewChild,
} from "@angular/core";
import type { Decision } from "@mane/shared";
import { splitByAuthor, type PlacedBlock } from "./line-text";
import { followTheme, monaco } from "./monaco";
import { visibleLines } from "./request-text";
import { STRINGS } from "./strings";
import { hiddenRanges, visibleText } from "./visible-text";

const LINE_HEIGHT = 20;
/** Room above the first line for the buttons of a block that starts there. */
const TOP_SPACE = 24;
/** Width kept for the buttons at the right of the code. */
const BUTTONS_WIDTH = 150;

export interface Caret {
  line: number;
  column: number;
}

/** A block with its place on the screen. */
interface ShownBlock extends PlacedBlock {
  top: number;
  bottom: number;
  buttonsTop: number;
}

/**
 * A whole file with the changes to decide inside it. The blocks are ours: Monaco
 * only draws them, so what is decided is what is shown. What the user types is
 * given out: who uses this saves it.
 */
@Component({
  selector: "app-code-editor",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    "(pointermove)": "point($event)",
    "(pointerleave)": "pointed.set(null)",
  },
  template: `
    <div #editor class="editor"></div>
    <div class="layer">
      <!-- While typing the blocks are those of the text before. -->
      @for (shown of typing() ? [] : shownBlocks(); track shown.block.id) {
        <div
          class="decide"
          role="group"
          [class.on]="shown.block.id === offered()"
          [style.top.px]="shown.buttonsTop"
          [attr.aria-label]="strings.changeAt + ' ' + shown.line"
          [attr.aria-description]="describe(shown)"
          (focusin)="reveal(shown)"
        >
          <button
            type="button"
            [disabled]="disabled() || !canAccept()"
            (click)="
              decide.emit({ blockId: shown.block.id, decision: 'accept' })
            "
          >
            {{ strings.accept }}
          </button>
          <button
            type="button"
            [disabled]="disabled()"
            (click)="
              decide.emit({ blockId: shown.block.id, decision: 'reject' })
            "
          >
            {{ strings.reject }}
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      flex: 1;
      min-height: 0;
    }
    .editor {
      height: 100%;
    }
    /* Not a scroll container: a focused button must not move it. */
    .layer {
      position: absolute;
      inset: 0 14px 0 0;
      overflow: clip;
      pointer-events: none;
    }
    .decide {
      position: absolute;
      right: 8px;
      display: flex;
      overflow: hidden;
      border: 1px solid var(--edge);
      border-radius: 3px;
      background: var(--raised);
      opacity: 0;
    }
    .decide.on,
    .decide:focus-within {
      opacity: 1;
      pointer-events: auto;
    }
    button {
      height: 20px;
      padding: 0 9px;
      border: 0;
      background: none;
      font-size: 12.5px;
      cursor: pointer;
    }
    button + button {
      border-left: 1px solid var(--edge);
    }
    button:hover:enabled {
      background: var(--hover);
    }
    button:disabled {
      color: var(--muted);
      cursor: default;
    }
  `,
})
export class CodeEditor implements OnInit, OnDestroy {
  /** Decides the language. */
  readonly path = input.required<string>();
  readonly content = input.required<string>();
  /** Folds long lines: a request has whole files in one. */
  readonly wrap = input(false);
  /** What is still to decide in this file. */
  readonly blocks = input<readonly PlacedBlock[]>([]);
  readonly disabled = input(false);
  readonly editable = input(false);
  /** Said to who types when it is not. */
  readonly whyNot = input("");
  /** What is typed is not in `content` and `blocks` yet. */
  readonly typing = input(false);
  /** The lines the user wrote or changed, from 1. */
  readonly ownLines = input<ReadonlySet<number>>(new Set());
  readonly canAccept = input(true);
  /** The line whose step is shown, from 1. */
  readonly chosenLine = input<number | null>(null);
  readonly decide = output<{ blockId: string; decision: Decision }>();
  /** The number of the line the user chose, from 1. */
  readonly chooseLine = output<number>();
  readonly caretMoved = output<Caret>();
  /** The whole text, with `\n`, after each change of the user. */
  readonly typed = output<string>();
  /** Some hidden characters were taken out of what the user pasted. */
  readonly cleaned = output();
  /** Whether Tab goes to the next control instead of writing. */
  readonly tabLeaves = output<boolean>();
  /** The name of the language, for the status bar. */
  readonly language = output<string>();
  /** Where the chosen line is on the screen; `null` without one. */
  readonly chosenAt = output<number | null>();

  protected readonly strings = STRINGS;
  protected readonly shownBlocks = signal<ShownBlock[]>([]);
  /** The block under the mouse. */
  protected readonly pointed = signal<string | null>(null);
  readonly #caretLine = signal(1);
  /** The block whose buttons are visible: under the mouse, or at the caret. */
  protected readonly offered = computed(() => {
    const line = this.#caretLine();
    const atCaret = this.blocks().find(
      (placed) =>
        line >= placed.line &&
        line < placed.line + Math.max(1, placed.block.added.length),
    );
    return this.pointed() ?? atCaret?.block.id ?? null;
  });

  protected readonly host =
    viewChild.required<ElementRef<HTMLElement>>("editor");
  #editor!: monaco.editor.IStandaloneCodeEditor;
  #decorations!: monaco.editor.IEditorDecorationsCollection;
  #zones: string[] = [];
  #shownPath: string | null = null;
  /** Chosen by the user, for when the file can be written. */
  readonly #tabMoves = signal(false);
  readonly #ready = signal(false);

  constructor() {
    effect(() => {
      if (!this.#ready()) return;
      this.#editor.updateOptions({ wordWrap: this.wrap() ? "on" : "off" });
    });
    effect(() => {
      if (!this.#ready()) return;
      const editable = this.editable();
      // The keyboard must always be able to leave a file that is only read.
      const tabFocusMode = !editable || this.#tabMoves();
      this.#editor.updateOptions({
        readOnly: !editable,
        readOnlyMessage: { value: this.whyNot() || STRINGS.readOnly },
        tabFocusMode,
      });
      this.tabLeaves.emit(tabFocusMode);
    });
    // In this order: the lines first, then what is drawn on them.
    effect(() => {
      if (!this.#ready()) return;
      this.#show(this.path(), this.content());
    });
    effect(() => {
      if (!this.#ready()) return;
      this.content();
      this.#draw(this.blocks(), this.chosenLine(), this.ownLines());
      this.#place();
    });
  }

  ngOnInit(): void {
    followTheme();
    const styles = getComputedStyle(document.documentElement);
    this.#editor = monaco.editor.create(this.host().nativeElement, {
      model: null,
      readOnly: true,
      tabFocusMode: true,
      // Without the language services it would only suggest words at random.
      quickSuggestions: false,
      suggestOnTriggerCharacters: false,
      wordBasedSuggestions: "off",
      dropIntoEditor: { enabled: false },
      automaticLayout: true,
      fontFamily: styles.getPropertyValue("--mono"),
      fontSize: 13,
      lineHeight: LINE_HEIGHT,
      padding: { top: TOP_SPACE, bottom: 40 },
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      lineNumbersMinChars: 4,
      renderLineHighlight: "line",
      renderLineHighlightOnlyWhenFocus: false,
      overviewRulerLanes: 0,
      // Its corners are drawn in the colour of the background, not of the line.
      roundedSelection: false,
      stickyScroll: { enabled: false },
      // A line is never cut: what is approved must all be there.
      stopRenderingLineAfter: -1,
      ariaLabel: STRINGS.code,
    });
    const editor = this.#editor;
    this.#decorations = editor.createDecorationsCollection();
    editor.onMouseUp(({ event, target }) => {
      const { MouseTargetType: type } = monaco.editor;
      const onLine =
        target.type === type.CONTENT_TEXT ||
        target.type === type.CONTENT_EMPTY ||
        target.type === type.GUTTER_LINE_NUMBERS;
      // Selecting text to copy it is not a click.
      const isClick = editor.getSelection()?.isEmpty() ?? true;
      const number = target.type === type.GUTTER_LINE_NUMBERS;
      if (event.leftButton && onLine && (isClick || number)) {
        this.chooseLine.emit(target.position.lineNumber);
      }
    });
    // The same without a mouse, and in the menu of the editor.
    editor.addAction({
      id: "mane.show-origin",
      label: STRINGS.showOrigin,
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
      contextMenuGroupId: "navigation",
      run: () => {
        const position = editor.getPosition();
        if (position) this.chooseLine.emit(position.lineNumber);
      },
    });
    // The Ctrl key on every system: Cmd+M and Win+M minimize the window.
    const ctrl = navigator.userAgent.includes("Mac")
      ? monaco.KeyMod.WinCtrl
      : monaco.KeyMod.CtrlCmd;
    editor.addAction({
      id: "mane.toggle-tab",
      label: STRINGS.toggleTab,
      keybindings: [ctrl | monaco.KeyCode.KeyM],
      run: () => {
        this.#tabMoves.update((moves) => !moves);
      },
    });
    editor.onDidChangeModelContent(() => {
      this.#receiveTyped();
    });
    editor.onDidChangeCursorPosition(({ position }) => {
      this.#moveCaret(position);
    });
    editor.onDidScrollChange(() => {
      this.#place();
    });
    editor.onDidLayoutChange(() => {
      this.#place();
    });
    // Searching adds room above the lines without scrolling.
    editor.onDidContentSizeChange(() => {
      this.#place();
    });
    editor.onDidChangeHiddenAreas(() => {
      this.#place();
    });
    this.#ready.set(true);
  }

  ngOnDestroy(): void {
    this.chosenAt.emit(null);
    this.#editor.getModel()?.dispose();
    this.#editor.dispose();
  }

  protected describe({ block, line }: PlacedBlock): string {
    const authors = new Set(
      splitByAuthor(line, block.added.length, this.ownLines()).map((run) =>
        run.own ? STRINGS.linesByYou : STRINGS.linesByAgent,
      ),
    );
    const removed = block.removed.map(visibleText).join("\n");
    return [
      ...authors,
      ...(removed ? [`${STRINGS.removes}: ${removed}`] : []),
    ].join(". ");
  }

  /** The keyboard reached the buttons of a block that may be out of sight. */
  protected reveal({ line }: PlacedBlock): void {
    const last = this.#editor.getModel()?.getLineCount() ?? 1;
    this.#editor.revealLineInCenterIfOutsideViewport(Math.min(line, last));
  }

  protected point(event: PointerEvent): void {
    // On the buttons the block stays the same, also above its first line.
    if (event.target instanceof Element && event.target.closest(".decide")) {
      return;
    }
    const y = event.clientY - this.#rect().top;
    const block = this.shownBlocks().find(
      ({ top, bottom }) => y >= top && y < bottom,
    );
    this.pointed.set(block?.block.id ?? null);
  }

  #characterWidth(): number {
    const info: unknown = this.#editor.getOption(
      monaco.editor.EditorOption.fontInfo,
    );
    const { typicalHalfwidthCharacterWidth: width } =
      info as monaco.editor.FontInfo;
    return width;
  }

  #rect(): DOMRect {
    return this.host().nativeElement.getBoundingClientRect();
  }

  #moveCaret({ lineNumber, column }: monaco.IPosition): void {
    this.#caretLine.set(lineNumber);
    this.caretMoved.emit({ line: lineNumber, column });
  }

  /** The model was changed by the user: the app replaces it as a whole. */
  #receiveTyped(): void {
    const model = this.#editor.getModel();
    if (!model) return;
    const text = model.getValue();
    const hidden = hiddenRanges(text);
    if (hidden.length === 0) {
      this.typed.emit(text);
      return;
    }
    // They would be written without being seen. Taken out after this event,
    // which cannot change the model; then this runs again.
    queueMicrotask(() => {
      if (model.isDisposed() || model.getValue() !== text) return;
      this.#editor.executeEdits(
        "mane.hidden",
        hidden.map(({ start, end }) => ({
          range: monaco.Range.fromPositions(
            model.getPositionAt(start),
            model.getPositionAt(end),
          ),
          text: "",
        })),
      );
      this.cleaned.emit();
    });
  }

  #show(path: string, content: string): void {
    const editor = this.#editor;
    // What is approved must look like what gets written.
    const text = visibleLines(content.replace(/^\uFEFF/, ""));
    // What the user typed, now saved: the caret and the undo steps stay.
    if (path === this.#shownPath && editor.getModel()?.getValue() === text) {
      return;
    }
    // The same file read again stays where it was.
    const view = path === this.#shownPath ? editor.saveViewState() : null;
    this.#shownPath = path;
    editor.getModel()?.dispose();
    const model = monaco.editor.createModel(
      text,
      undefined,
      monaco.Uri.file(path),
    );
    // On Windows a single line would make it `\r\n`.
    model.setEOL(monaco.editor.EndOfLineSequence.LF);
    // Its yellow would look like the thread, and its green is too light.
    model.updateOptions({
      bracketColorizationOptions: {
        enabled: false,
        independentColorPoolPerBracketType: false,
      },
    });
    editor.setModel(model);
    if (view) editor.restoreViewState(view);
    this.#moveCaret(editor.getPosition() ?? { lineNumber: 1, column: 1 });
    const id = model.getLanguageId();
    const known = monaco.languages.getLanguages().find((one) => one.id === id);
    this.language.emit(known?.aliases?.[0] ?? id);
  }

  #draw(
    blocks: readonly PlacedBlock[],
    chosen: number | null,
    own: ReadonlySet<number>,
  ): void {
    const editor = this.#editor;
    const last = editor.getModel()?.getLineCount() ?? 1;
    const decorations: monaco.editor.IModelDeltaDecoration[] = blocks.flatMap(
      ({ block, line }) =>
        splitByAuthor(line, block.added.length, own).map((run) => ({
          range: new monaco.Range(run.first, 1, run.last, 1),
          options: {
            isWholeLine: true,
            className: "added-line",
            marginClassName: "added-line",
            linesDecorationsClassName: run.own ? "own-bar" : "added-bar",
            linesDecorationsTooltip: run.own
              ? STRINGS.linesByYou
              : STRINGS.linesByAgent,
          },
        })),
    );
    if (chosen !== null && chosen <= last) {
      decorations.push({
        range: new monaco.Range(chosen, 1, chosen, 1),
        options: {
          isWholeLine: true,
          className: "chosen-line",
          lineNumberClassName: "chosen-number",
          zIndex: 1,
        },
      });
    }
    this.#decorations.set(decorations);

    const characterWidth = this.#characterWidth();
    editor.changeViewZones((zones) => {
      for (const id of this.#zones) zones.removeZone(id);
      this.#zones = blocks
        .filter(({ block }) => block.removed.length > 0)
        .map(({ block, line }) => {
          const lines = block.removed.map(visibleText);
          const domNode = document.createElement("div");
          domNode.className = "removed-lines";
          domNode.textContent = lines.join("\n");
          editor.applyFontInfo(domNode);
          const marginDomNode = document.createElement("div");
          marginDomNode.className = "removed-margin";
          return zones.addZone({
            afterLineNumber: Math.min(line - 1, last),
            heightInPx: lines.length * LINE_HEIGHT,
            minWidthInPx:
              Math.max(...lines.map((text) => text.length)) * characterWidth,
            domNode,
            marginDomNode,
          });
        });
    });
  }

  /** Finds where the blocks and the chosen line are now. */
  #place(): void {
    const editor = this.#editor;
    const model = editor.getModel();
    if (!model) return;
    const scrollTop = editor.getScrollTop();
    const { contentLeft, width } = editor.getLayoutInfo();
    const characterWidth = this.#characterWidth();
    const last = model.getLineCount();
    // Removed lines come before their line: they start where the line above
    // ends. The first has none above, and searching makes room over it.
    const topOf = ({ block, line }: PlacedBlock) =>
      line === 1
        ? editor.getTopForLineNumber(1) - block.removed.length * LINE_HEIGHT
        : editor.getBottomForLineNumber(Math.min(line - 1, last));
    this.shownBlocks.set(
      this.blocks().map((placed) => {
        const { block } = placed;
        const top = topOf(placed) - scrollTop;
        const rows = Math.max(1, block.removed.length + block.added.length);
        const first = visibleText(block.removed[0] ?? block.added[0] ?? "");
        const end =
          contentLeft + first.length * characterWidth - editor.getScrollLeft();
        const covers = end > width - BUTTONS_WIDTH;
        return {
          ...placed,
          top,
          bottom: top + rows * LINE_HEIGHT,
          buttonsTop: covers ? top - LINE_HEIGHT - 2 : top - 1,
        };
      }),
    );
    const chosen = this.chosenLine();
    if (chosen === null || chosen > last) {
      this.chosenAt.emit(null);
      return;
    }
    const y = editor.getTopForLineNumber(chosen) - scrollTop + LINE_HEIGHT / 2;
    const { top, height } = this.#rect();
    this.chosenAt.emit(top + Math.min(height - 10, Math.max(10, y)));
  }
}
