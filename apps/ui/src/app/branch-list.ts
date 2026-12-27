import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from "@angular/core";
import type { BranchSummary } from "@mane/shared";
import { STRINGS } from "./strings";
import { visibleText } from "./visible-text";

type Changed = BranchSummary["changed"][number];

/** What an item is called: the names of some are ours and say nothing. */
function nameOf({ kind, source }: Changed): string {
  if (kind === "instruction" || kind === "user") return STRINGS.itemKinds[kind];
  if (kind === "search") return visibleText(source);
  return visibleText(source.split("/").at(-1) ?? source);
}

/** The branches of the session: which one is active, and how they started. */
@Component({
  selector: "app-branch-list",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2>{{ strings.branches }}</h2>
    <ul class="scroll">
      @for (branch of rows(); track branch.id) {
        <li [attr.aria-current]="branch.active ? 'true' : null">
          <span class="text">
            <span [class.born]="branch.born">{{ branch.name }}</span>
            <small>{{ branch.note }}</small>
          </span>
          @if (branch.active) {
            <small>{{ strings.currentBranch }}</small>
          } @else {
            <button
              class="btn bare"
              type="button"
              [attr.aria-description]="branch.name"
              [disabled]="disabled()"
              (click)="choose.emit(branch.id)"
            >
              {{ strings.switchBranch }}
            </button>
            <button
              class="btn bare"
              type="button"
              [attr.aria-description]="branch.name"
              [disabled]="disabled()"
              (click)="compare.emit(branch.id)"
            >
              {{ strings.compare }}
            </button>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: flex;
      flex: none;
      flex-direction: column;
      max-height: 40%;
      border-top: 1px solid var(--border);
    }
    h2 {
      padding: var(--space-2) var(--space-4) var(--space-1);
      color: var(--text-muted);
      font-size: 12px;
      font-weight: 500;
    }
    ul {
      padding: 0 var(--space-2) var(--space-2);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      padding: var(--space-1) var(--space-2);
      border-radius: var(--radius-md);
    }
    li[aria-current] {
      background: var(--selected-bg);
    }
    .text {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .text small {
      display: block;
    }
    /* Born from "Restart from here". */
    .born {
      padding: 0 var(--space-1);
      border-radius: var(--radius-sm);
      background: var(--branch-bg);
      color: var(--branch);
    }
    small {
      color: var(--text-muted);
      font-size: 12px;
      line-height: 16px;
    }
  `,
})
export class BranchList {
  readonly branches = input.required<BranchSummary[]>();
  readonly disabled = input(false);
  /** The id of the branch to go to. */
  readonly choose = output<string>();
  readonly compare = output<string>();
  protected readonly strings = STRINGS;
  protected readonly rows = computed(() =>
    this.branches().map((branch, index) => {
      const names = (state: Changed["state"]) =>
        branch.changed.filter((one) => one.state === state).map(nameOf);
      const [off, edited] = [names("off"), names("edited")];
      const note = [
        branch.fromStep === null
          ? null
          : `${STRINGS.fromStep} ${String(branch.fromStep)}`,
        off.length > 0 ? `${STRINGS.without} ${off.join(", ")}` : null,
        edited.length > 0
          ? `${STRINGS.editedInBranch} ${edited.join(", ")}`
          : null,
      ];
      return {
        id: branch.id,
        active: branch.active,
        born: branch.fromStep !== null,
        name: `${STRINGS.branch} ${String(index + 1)}`,
        note: note.filter((part) => part !== null).join(", "),
      };
    }),
  );
}
