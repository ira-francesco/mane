import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  type OnDestroy,
  signal,
} from "@angular/core";
import { strandPath, strandWidths } from "./strand-shapes";

interface Strand {
  path: string;
  width: number;
  isNew: boolean;
  /** Shown by a test, never by its width. */
  isCause: boolean;
  isOff: boolean;
}

/** An item of the context panel marks its row with these attributes. */
const ROW = "[data-strand]";

/**
 * The strands from the chosen line to each item of the context. A picture of
 * what the panel already says, so it is hidden from screen readers.
 */
@Component({
  selector: "app-strands",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { "aria-hidden": "true" },
  template: `
    <svg>
      @for (strand of strands(); track $index) {
        <path
          [class.new]="strand.isNew"
          [class.cause]="strand.isCause"
          [attr.d]="strand.path"
          [attr.stroke-width]="strand.width"
          [attr.pathLength]="strand.isOff ? 100 : null"
          [attr.stroke-dasharray]="strand.isOff ? '38 200' : null"
        />
      }
    </svg>
  `,
  styles: `
    :host {
      position: relative;
      min-width: 0;
    }
    svg {
      position: absolute;
      inset: 0;
      /* Also over the handle, up to the panel. */
      width: calc(100% + 5px);
      height: 100%;
      pointer-events: none;
    }
    path {
      fill: none;
      stroke: var(--border-strong);
    }
    path.new {
      stroke: var(--focus);
    }
    path.cause {
      stroke: var(--cause);
    }
  `,
})
export class Strands implements OnDestroy {
  /** Where the chosen line is on the screen; `null` if there is none. */
  readonly from = input.required<number | null>();
  readonly panel = input.required<HTMLElement>();
  protected readonly strands = signal<Strand[]>([]);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  #frame = 0;

  constructor() {
    const update = () => {
      this.#update();
    };
    effect((onCleanup) => {
      const panel = this.panel();
      const resized = new ResizeObserver(update);
      resized.observe(panel);
      resized.observe(this.#element);
      // Items that open, close, or are switched off.
      const changed = new MutationObserver(update);
      changed.observe(panel, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["data-strand", "data-state", "class"],
      });
      // Scrolling does not bubble.
      panel.addEventListener("scroll", update, {
        capture: true,
        passive: true,
      });
      onCleanup(() => {
        resized.disconnect();
        changed.disconnect();
        panel.removeEventListener("scroll", update, { capture: true });
      });
    });
    effect(() => {
      this.from();
      update();
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.#frame);
  }

  /** Once the page is laid out, however many reasons there were. */
  #update(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => {
      this.strands.set(this.#measure());
    });
  }

  #measure(): Strand[] {
    const from = this.from();
    if (from === null) return [];
    const box = this.#element.getBoundingClientRect();
    const rows = [...this.panel().querySelectorAll<HTMLElement>(ROW)];
    const widths = strandWidths(
      rows.map(({ dataset }) =>
        dataset["strand"] ? Number(dataset["strand"]) : null,
      ),
    );
    const list = rows[0]?.closest(".scroll")?.getBoundingClientRect() ?? box;
    let start = from - box.top - widths.reduce((a, b) => a + b, 0) / 2;
    return rows.map((row, index) => {
      const width = widths[index] ?? 0;
      const center = start + width / 2;
      start += width;
      const { top, height } = row.getBoundingClientRect();
      const end = Math.min(list.bottom, Math.max(list.top, top + height / 2));
      const states = (row.dataset["state"] ?? "").split(" ");
      return {
        width,
        path: strandPath(center, end - box.top, box.width + 5),
        isNew: states.includes("new"),
        isCause: states.includes("cause"),
        isOff: states.includes("off"),
      };
    });
  }
}
