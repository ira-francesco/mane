import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  type OnDestroy,
} from "@angular/core";
import { monaco } from "./monaco";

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
  readonly #editor = monaco.editor.create(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    { model: null, readOnly: true, automaticLayout: true },
  );

  constructor() {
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
