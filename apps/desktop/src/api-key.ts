// The API key on disk, encrypted. It runs in the main process only.
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { apiKeySchema, type AppState } from "@mane/shared";

/** The asynchronous functions of Electron's `safeStorage`. */
export interface KeyCrypto {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(plainText: string): Promise<Buffer>;
  decryptStringAsync(
    encrypted: Buffer,
  ): Promise<{ result: string; shouldReEncrypt: boolean }>;
}

export interface ApiKeyStoreOptions {
  file: string;
  crypto: KeyCrypto;
  /** True on Linux without a password manager: encryption protects nothing. */
  isPlainText: () => boolean;
  logError: (message: string) => void;
}

export type KeyState = AppState["apiKey"];

/**
 * Keeps the key in memory and, when the system can protect it, on disk. Error
 * details are never logged: they could contain the key.
 */
export class ApiKeyStore {
  #key: string | null = null;
  #state: KeyState = "missing";
  readonly #options: ApiKeyStoreOptions;

  constructor(options: ApiKeyStoreOptions) {
    this.#options = options;
  }

  get key(): string | null {
    return this.#key;
  }

  get state(): KeyState {
    return this.#state;
  }

  /** Reads the saved key, if there is one that can still be decrypted. */
  async load(): Promise<void> {
    let encrypted: Buffer;
    try {
      encrypted = await readFile(this.#options.file);
    } catch (error) {
      if (!(error instanceof Error && "code" in error)) throw error;
      if (error.code !== "ENOENT") {
        this.#options.logError("The saved API key cannot be read.");
      }
      return;
    }
    if (!(await this.#canProtect())) return;
    try {
      const { result, shouldReEncrypt } =
        await this.#options.crypto.decryptStringAsync(encrypted);
      this.#key = apiKeySchema.parse(result);
      this.#state = "saved";
      if (shouldReEncrypt) await this.set(this.#key);
    } catch {
      this.#options.logError("The saved API key cannot be decrypted.");
    }
  }

  /**
   * The key is usable at once. Returns false if saving it failed: it is then
   * only in memory. Where it cannot be protected it is not saved on purpose.
   */
  async set(key: string): Promise<boolean> {
    this.#key = key;
    this.#state = "memory";
    const { file, crypto } = this.#options;
    const temporary = `${file}.tmp`;
    try {
      if (!(await this.#canProtect())) {
        // An older key must not come back at the next start.
        await rm(file, { force: true });
        return true;
      }
      const encrypted = await crypto.encryptStringAsync(key);
      await writeFile(temporary, encrypted, { mode: 0o600 });
      await rename(temporary, file);
      this.#state = "saved";
      return true;
    } catch {
      this.#options.logError("The API key could not be saved.");
      await rm(temporary, { force: true });
      await rm(file, { force: true });
      return false;
    }
  }

  async #canProtect(): Promise<boolean> {
    return (
      !this.#options.isPlainText() &&
      (await this.#options.crypto.isAsyncEncryptionAvailable())
    );
  }
}
