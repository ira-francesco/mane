import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  computed,
  signal,
} from "@angular/core";
import type { AppState, CommandError, CommandResult } from "@mane/shared";
import { APP_BRIDGE } from "./app-bridge";
import { FirstStart } from "./first-start";
import { RecordedSession } from "./recorded-session";
import { STRINGS } from "./strings";
import { Workspace } from "./workspace";

@Component({
  selector: "app-root",
  imports: [FirstStart, RecordedSession, Workspace],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="notices">
      @if (state()?.closing) {
        <div class="notice" role="alertdialog" aria-labelledby="closing-text">
          <p id="closing-text">{{ strings.closeWarning }}</p>
          <button class="btn main" type="button" (click)="answerClose(false)">
            {{ strings.keepOpen }}
          </button>
          <button class="btn" type="button" (click)="answerClose(true)">
            {{ strings.closeAnyway }}
          </button>
        </div>
      }
      @if (state()?.agent === "crashed") {
        <div class="notice" role="alert">
          <p>{{ strings.agentCrashed }}</p>
          <button class="btn main" type="button" (click)="restart()">
            {{ strings.restartAgent }}
          </button>
        </div>
      }
      @if (state()?.git === false) {
        <p class="notice" role="alert">{{ strings.gitMissing }}</p>
      }
      @if (error(); as code) {
        <div class="notice" role="alert">
          <p>{{ strings.errors[code] }}</p>
          @if (code === "unreviewed-changes") {
            <button class="btn" type="button" (click)="openFolder(true)">
              {{ strings.openAnyway }}
            </button>
            <button class="btn main" type="button" (click)="error.set(null)">
              {{ strings.cancel }}
            </button>
          } @else {
            <button class="btn" type="button" (click)="error.set(null)">
              {{ strings.close }}
            </button>
          }
        </div>
      }
      @if (failed()) {
        <p class="notice" role="alert">{{ strings.bridgeError }}</p>
      }
    </div>
    @if (recorded()) {
      @defer (when recorded()) {
        <app-recorded-session (closed)="recorded.set(false)" />
      } @error {
        <p class="notice" role="alert">{{ strings.bridgeError }}</p>
      }
    } @else if (state(); as current) {
      @if (current.project; as project) {
        <app-workspace
          [project]="project"
          [state]="current"
          [opening]="opening()"
          [canOpen]="canOpen()"
          (openFolder)="openFolder(false)"
        />
      } @else {
        <app-first-start
          [state]="current"
          [opening]="opening()"
          [canOpen]="canOpen()"
          (openFolder)="openFolder(false)"
          (openRecorded)="recorded.set(true)"
        />
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      height: 100vh;
      /* Only the panels scroll, never the page. */
      overflow: clip;
    }
  `,
})
export class App {
  protected readonly strings = STRINGS;
  protected readonly state = signal<AppState | null>(null);
  /** Why the last command did not work. */
  protected readonly error = signal<CommandError | null>(null);
  protected readonly failed = signal(false);
  protected readonly opening = signal(false);
  /** True while the recorded session is shown. */
  protected readonly recorded = signal(false);
  protected readonly canOpen = computed(() => {
    const state = this.state();
    return (
      !this.opening() &&
      state?.agent === "running" &&
      state.git === true &&
      state.turn?.status !== "running"
    );
  });
  readonly #bridge = inject(APP_BRIDGE);

  constructor() {
    const stop = this.#bridge.onState((state) => {
      this.state.set(state);
    });
    inject(DestroyRef).onDestroy(stop);
    void this.#readState();
  }

  protected restart(): void {
    this.#bridge.restartAgent().catch((error: unknown) => {
      this.#fail(error);
    });
  }

  protected answerClose(close: boolean): void {
    this.#bridge.answerClose(close).catch((error: unknown) => {
      this.#fail(error);
    });
  }

  protected openFolder(discardChanges: boolean): void {
    this.opening.set(true);
    void this.#run(() => this.#bridge.openFolder(discardChanges)).finally(
      () => {
        this.opening.set(false);
      },
    );
  }

  async #run(command: () => Promise<CommandResult>): Promise<void> {
    this.error.set(null);
    try {
      this.error.set((await command()).error);
    } catch (error) {
      this.#fail(error);
    }
  }

  async #readState(): Promise<void> {
    try {
      const state = await this.#bridge.getState();
      // An event received in the meantime is newer than this answer.
      if (this.state() === null) this.state.set(state);
    } catch (error) {
      this.#fail(error);
    }
  }

  #fail(error: unknown): void {
    console.error(error);
    this.failed.set(true);
  }
}
