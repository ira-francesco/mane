// Saves what the user types, a little after they type it. No Angular here.
import type { CommandError, FileContentResult } from "@mane/shared";

type TextFile = Extract<FileContentResult, { kind: "text" }>;

export interface DraftSaverOptions {
  write: (
    path: string,
    before: string,
    text: string,
  ) => Promise<FileContentResult>;
  /** Everything typed is saved, and the user stopped for a moment. */
  onSettled: (path: string, file: TextFile) => Promise<void>;
  onFailed: (error: CommandError) => void;
  /** The least time between two savings. */
  waitMs: number;
}

/**
 * The first character is saved at once: from then on the app knows there is
 * something to decide before closing. The others are saved every `waitMs`.
 */
export class DraftSaver {
  #path = "";
  /** The content of the file as it was last read or saved. */
  #saved = "";
  /** Not saved yet. */
  #typed: string | null = null;
  /** The last saving, until it is shown. */
  #file: TextFile | null = null;
  #running: Promise<void> | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #failed = false;
  /** Grows when another file is opened: older answers no longer count. */
  #opening = 0;
  readonly #options: DraftSaverOptions;

  constructor(options: DraftSaverOptions) {
    this.#options = options;
  }

  /** From now on this is what is typed on. Forgets what was not saved. */
  open(path: string, content: string): void {
    this.#stopTimer();
    this.#opening++;
    this.#path = path;
    this.#saved = content;
    this.#typed = null;
    this.#file = null;
    this.#running = null;
    this.#failed = false;
  }

  type(text: string): void {
    this.#typed = text;
    if (this.#timer === null && this.#running === null) this.#start();
  }

  /** Something was typed after the last saving started. */
  get hasMore(): boolean {
    return this.#typed !== null || this.#running !== null;
  }

  /** Saves everything now. False if it was not possible. */
  async flush(): Promise<boolean> {
    this.#stopTimer();
    this.#failed = false;
    // In a loop: something may be typed while the rest is being saved.
    for (;;) {
      if (this.#running) await this.#running;
      else if (this.#typed !== null) this.#start();
      else break;
      this.#stopTimer();
      if (this.#hasFailed()) return false;
    }
    await this.#settle();
    return true;
  }

  // Behind a method, or the compiler takes the value above for the current one.
  #hasFailed(): boolean {
    return this.#failed;
  }

  #start(): void {
    const running = this.#save().finally(() => {
      if (this.#running === running) this.#running = null;
    });
    this.#running = running;
  }

  async #save(): Promise<void> {
    const text = this.#typed;
    if (text === null) return;
    const opening = this.#opening;
    this.#typed = null;
    let result: FileContentResult;
    try {
      result = await this.#options.write(this.#path, this.#saved, text);
    } catch (error) {
      console.error(error);
      result = { kind: "error", error: "write-failed" };
    }
    if (opening !== this.#opening) return;
    if (result.kind !== "text") {
      // Kept, to try again.
      this.#typed ??= text;
      this.#failed = true;
      this.#options.onFailed(
        result.kind === "error" ? result.error : "write-failed",
      );
      return;
    }
    this.#failed = false;
    this.#saved = result.content;
    this.#file = result;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      if (this.#typed !== null) this.#start();
      else void this.#settle();
    }, this.#options.waitMs);
  }

  async #settle(): Promise<void> {
    const file = this.#file;
    this.#file = null;
    if (file) await this.#options.onSettled(this.#path, file);
  }

  #stopTimer(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }
}
