import {
  ChangeDetectionStrategy,
  Component,
  input,
  model,
} from "@angular/core";

const MIN = 200;
const MAX = 560;
const STEP = 16;

/** Changes the width of the panel beside it, with the mouse or the arrows. */
@Component({
  selector: "app-resize-handle",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: "separator",
    tabindex: "0",
    "aria-orientation": "vertical",
    "aria-valuemin": "200",
    "aria-valuemax": "560",
    "[attr.aria-valuenow]": "size()",
    "[attr.aria-label]": "label()",
    "(pointerdown)": "start($event)",
    "(pointermove)": "move($event)",
    "(pointerup)": "drag = null",
    "(pointercancel)": "drag = null",
    "(keydown)": "press($event)",
  },
  template: "",
  styles: `
    :host {
      z-index: 1;
      cursor: col-resize;
      touch-action: none;
    }
    :host(:hover),
    :host(:focus-visible) {
      background: var(--border-strong);
    }
  `,
})
export class ResizeHandle {
  readonly size = model.required<number>();
  readonly label = input.required<string>();
  /** The panel is at its left, or at its right. */
  readonly panel = input.required<"left" | "right">();
  protected drag: { x: number; size: number } | null = null;

  protected start(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.drag = { x: event.clientX, size: this.size() };
  }

  protected move(event: PointerEvent): void {
    if (this.drag) this.#set(this.drag.size, event.clientX - this.drag.x);
  }

  protected press(event: KeyboardEvent): void {
    const by = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    this.#set(this.size(), by);
  }

  #set(size: number, by: number): void {
    const wanted = this.panel() === "left" ? size + by : size - by;
    this.size.set(Math.round(Math.min(MAX, Math.max(MIN, wanted))));
  }
}
