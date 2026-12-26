import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from "@angular/core";
import { APP_NAME, type AgentStatus } from "@mane/shared";
import { APP_BRIDGE } from "./app-bridge";
import { STRINGS } from "./strings";

@Component({
  selector: "app-root",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>{{ appName }}</h1>
    @if (status(); as current) {
      <p role="status">{{ strings.agentStatus[current] }}</p>
    }
    @if (status() === "crashed") {
      <button type="button" (click)="restart()">
        {{ strings.restartAgent }}
      </button>
    }
    @if (failed()) {
      <p role="alert">{{ strings.bridgeError }}</p>
    }
  `,
})
export class App {
  protected readonly appName = APP_NAME;
  protected readonly strings = STRINGS;
  protected readonly status = signal<AgentStatus | null>(null);
  protected readonly failed = signal(false);
  readonly #bridge = inject(APP_BRIDGE);

  constructor() {
    const stop = this.#bridge.onAgentStatus((status) => {
      this.status.set(status);
    });
    inject(DestroyRef).onDestroy(stop);
    void this.#readStatus();
  }

  protected restart(): void {
    this.#bridge.restartAgent().catch((error: unknown) => {
      this.#fail(error);
    });
  }

  async #readStatus(): Promise<void> {
    try {
      const status = await this.#bridge.getAgentStatus();
      // An event received in the meantime is newer than this answer.
      if (this.status() === null) this.status.set(status);
    } catch (error) {
      this.#fail(error);
    }
  }

  #fail(error: unknown): void {
    console.error(error);
    this.failed.set(true);
  }
}
