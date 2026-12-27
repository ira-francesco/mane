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
            <span>{{ branch.name }}</span>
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
      max-height: 35%;
      border-top: 1px solid var(--rule);
    }
    h2 {
      padding: 6px 14px 2px;
      font-size: 14px;
      font-weight: 600;
    }
    li {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px 2px 14px;
    }
    li[aria-current] {
      background: var(--hover);
    }
    .text {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .text > * {
      display: block;
    }
    small {
      color: var(--muted);
      font-size: 12.5px;
      line-height: 15px;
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
        name: `${STRINGS.branch} ${String(index + 1)}`,
        note: note.filter((part) => part !== null).join(", "),
      };
    }),
  );
}
