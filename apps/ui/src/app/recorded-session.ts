import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  output,
  signal,
} from "@angular/core";
import { type AppState, recordingSchema } from "@mane/shared";
import session from "../recorded/session.json";
import { APP_BRIDGE } from "./app-bridge";
import { RecordedBridge } from "./recorded-bridge";
import { STRINGS } from "./strings";
import { type RecordedRestart, Workspace } from "./workspace";

const RECORDING = recordingSchema.parse(session);

/**
 * A session of the real model to look at, without a key and without a folder.
 * Loaded only when it is asked for: the recording is large.
 */
@Component({
  selector: "app-recorded-session",
  imports: [Workspace],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: RecordedBridge,
      useFactory: () => new RecordedBridge(RECORDING),
    },
    { provide: APP_BRIDGE, useExisting: RecordedBridge },
  ],
  template: `
    <div class="notice" role="status">
      <p>
        <b>{{ strings.recordedTitle }}</b> {{ strings.recordedNote }}
      </p>
      <button class="btn" type="button" (click)="closed.emit()">
        {{ strings.leaveRecording }}
      </button>
    </div>
    @if (state().project; as project) {
      <app-workspace
        [project]="project"
        [state]="state()"
        [opening]="false"
        [canOpen]="false"
        [recorded]="restart()"
      />
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      min-height: 0;
    }
  `,
})
export class RecordedSession {
  readonly closed = output();
  protected readonly strings = STRINGS;
  readonly #bridge = inject(RecordedBridge);
  protected readonly state = signal<AppState>(this.#bridge.state);
  protected readonly restart = computed<RecordedRestart>(() => ({
    ...RECORDING.restart,
    done: this.state().branches.length > 1,
    rule: RECORDING.testing[0]?.rule ?? null,
    tested: this.state().tests.length > 0,
  }));

  constructor() {
    this.#bridge.onState((state) => {
      this.state.set(state);
    });
    inject(DestroyRef).onDestroy(() => {
      this.#bridge.close();
    });
  }
}
