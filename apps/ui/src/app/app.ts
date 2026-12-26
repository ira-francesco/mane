import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from "@angular/core";
import {
  APP_NAME,
  type AppState,
  type CommandError,
  type CommandResult,
} from "@mane/shared";
import { ApiKeyForm } from "./api-key-form";
import { APP_BRIDGE } from "./app-bridge";
import { STRINGS } from "./strings";
import { Workspace } from "./workspace";

@Component({
  selector: "app-root",
  imports: [ApiKeyForm, Workspace],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      @if (state()?.closing) {
        <div class="closing" role="alertdialog" aria-labelledby="closing-text">
          <p id="closing-text">{{ strings.closeWarning }}</p>
          <button type="button" (click)="answerClose(false)">
            {{ strings.keepOpen }}
          </button>
          <button type="button" (click)="answerClose(true)">
            {{ strings.closeAnyway }}
          </button>
        </div>
      }
      <h1>{{ appName }}</h1>
      @if (state(); as current) {
        <p role="status">{{ strings.agentStatus[current.agent] }}</p>
        @if (current.agent === "crashed") {
          <button type="button" (click)="restart()">
            {{ strings.restartAgent }}
          </button>
        }
        @if (current.git === false) {
          <p role="alert">{{ strings.gitMissing }}</p>
        }

        @if (current.apiKey === "missing" || replacingKey()) {
          <app-api-key-form (save)="saveKey($event)" />
          @if (replacingKey()) {
            <button type="button" (click)="replacingKey.set(false)">
              {{ strings.cancel }}
            </button>
          }
        } @else {
          <p>
            {{
              current.apiKey === "saved"
                ? strings.apiKeySaved
                : strings.apiKeyInMemory
            }}
            <button type="button" (click)="replacingKey.set(true)">
              {{ strings.replaceApiKey }}
            </button>
          </p>

          <button
            type="button"
            [disabled]="
              opening() ||
              current.agent !== 'running' ||
              current.git !== true ||
              current.turn?.status === 'running'
            "
            (click)="openFolder(false)"
          >
            {{ opening() ? strings.opening : strings.openFolder }}
          </button>
          @if (current.project; as project) {
            <dl>
              <dt>{{ strings.openedFolder }}</dt>
              <dd>{{ project.name }}</dd>
              <dt>{{ strings.copiedFiles }}</dt>
              <dd>{{ project.copiedFiles }}</dd>
              <dt>{{ strings.skippedItems }}</dt>
              <dd>{{ project.skippedItems }}</dd>
            </dl>
          }
        }
      }
      @if (error(); as code) {
        <p role="alert">{{ strings.errors[code] }}</p>
        @if (code === "unreviewed-changes") {
          <button type="button" (click)="openFolder(true)">
            {{ strings.openAnyway }}
          </button>
          <button type="button" (click)="error.set(null)">
            {{ strings.cancel }}
          </button>
        }
      }
      @if (failed()) {
        <p role="alert">{{ strings.bridgeError }}</p>
      }
    </header>
    @if (state()?.project; as project) {
      <app-workspace
        [project]="project"
        [steps]="state()?.steps ?? []"
        [turn]="state()?.turn ?? null"
        [canSend]="
          state()?.agent === 'running' && state()?.apiKey !== 'missing'
        "
      />
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      height: 100vh;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 1rem;
      padding: 0 0.75rem;
    }
    .closing {
      display: flex;
      flex-basis: 100%;
      align-items: center;
      gap: 0.5rem;
      background: #fff3cd;
      padding: 0 0.75rem;
    }
    h1 {
      font-size: 1.1rem;
    }
    dl {
      display: flex;
      gap: 0.4rem;
      margin: 0;
    }
    dd {
      margin: 0 0.6rem 0 0;
    }
  `,
})
export class App {
  protected readonly appName = APP_NAME;
  protected readonly strings = STRINGS;
  protected readonly state = signal<AppState | null>(null);
  /** Why the last command did not work. */
  protected readonly error = signal<CommandError | null>(null);
  protected readonly failed = signal(false);
  protected readonly opening = signal(false);
  protected readonly replacingKey = signal(false);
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

  protected saveKey(key: string): void {
    this.replacingKey.set(false);
    void this.#run(() => this.#bridge.setApiKey(key));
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
