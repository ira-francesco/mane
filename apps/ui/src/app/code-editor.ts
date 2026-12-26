import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  type OnDestroy,
  output,
} from "@angular/core";
import { monaco } from "./monaco";
import { STRINGS } from "./strings";

/** A file, read only, with the colours of its language. */
@Component({
  selector: "app-code-editor",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: "",
  styles: `
    :host {
      display: block;
      flex: 1;
      min-height: 0;
    }
  `,
})
export class CodeEditor implements OnDestroy {
  /** Decides the language. */
  readonly path = input.required<string>();
  readonly content = input.required<string>();
  /** Folds long lines and never cuts them: a request has whole files in one. */
  readonly wrap = input(false);
  /** The number of the line the user chose, from 1. */
  readonly chooseLine = output<number>();
  readonly #editor = monaco.editor.create(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { model: null, readOnly: true, automaticLayout: true },
  );

  constructor() {
    this.#editor.onMouseDown(({ event, target }) => {
      if (event.leftButton && target.position) {
        this.chooseLine.emit(target.position.lineNumber);
      }
    });
    // The same without a mouse, and in the menu of the editor.
    this.#editor.addAction({
      id: "mane.show-origin",
      label: STRINGS.showOrigin,
      keybindings: [monaco.KeyCode.Enter],
      contextMenuGroupId: "navigation",
      run: (editor) => {
        const position = editor.getPosition();
        if (position) this.chooseLine.emit(position.lineNumber);
      },
    });
    effect(() => {
      this.#editor.updateOptions(
        this.wrap()
          ? { wordWrap: "on", stopRenderingLineAfter: -1 }
          : { wordWrap: "off", stopRenderingLineAfter: 10_000 },
      );
    });
    effect(() => {
      const uri = monaco.Uri.file(this.path());
      const content = this.content();
      this.#editor.getModel()?.dispose();
      this.#editor.setModel(monaco.editor.createModel(content, undefined, uri));
    });
  }

  ngOnDestroy(): void {
    this.#editor.getModel()?.dispose();
    this.#editor.dispose();
  }
}
