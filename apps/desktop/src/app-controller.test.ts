import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppState } from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentChild } from "./agent-supervisor.js";
import { ApiKeyStore, type KeyCrypto } from "./api-key.js";
import { AppController } from "./app-controller.js";

const KEY = "sk-test-FAKE-0123456789";

/** Reversible and unreadable, unlike the real one it needs no system. */
const scramble = (data: Buffer) => Buffer.from(data.map((byte) => byte ^ 0x5a));
const crypto: KeyCrypto = {
  isAsyncEncryptionAvailable: () => Promise.resolve(true),
  encryptStringAsync: (text) => Promise.resolve(scramble(Buffer.from(text))),
  decryptStringAsync: (data) =>
    Promise.resolve({
      result: scramble(data).toString(),
      shouldReEncrypt: false,
    }),
};

class FakeChild extends EventEmitter implements AgentChild {
  readonly sent: unknown[] = [];
  postMessage(message: unknown): void {
    this.sent.push(message);
  }
  kill(): void {
    this.sent.length = 0;
  }
}

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mane-key-"));
  file = join(dir, "api-key.bin");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function setup(
  overrides: Partial<{ crypto: KeyCrypto; isPlainText: boolean }> = {},
) {
  const published: AppState[] = [];
  const logs: string[] = [];
  const children: FakeChild[] = [];
  const logError = (message: string) => logs.push(message);
  const keys = new ApiKeyStore({
    file,
    crypto: overrides.crypto ?? crypto,
    isPlainText: () => overrides.isPlainText ?? false,
    logError,
  });
  const controller = new AppController({
    keys,
    spawnAgent: () => {
      const child = new FakeChild();
      children.push(child);
      return child;
    },
    chooseFolder: () => Promise.resolve(null),
    publish: (state) => published.push(state),
    logError,
  });
  const ready = (git = true) => {
    children.at(-1)?.emit("message", { type: "ready", git });
  };
  /** Everything that reaches the window or the logs. */
  const visible = () => JSON.stringify([published, logs, controller.state]);
  return { controller, keys, children, ready, visible };
}

const keyMessage = { type: "set-api-key", apiKey: KEY };

describe("the API key", () => {
  it("is saved encrypted, and never reaches the window or the logs", async () => {
    const { controller, children, ready, visible } = setup();
    await controller.start();
    ready();

    expect(await controller.setApiKey(KEY)).toEqual({ error: null });

    expect(controller.state.apiKey).toBe("saved");
    expect((await readFile(file)).includes(KEY)).toBe(false);
    expect(children[0]?.sent).toEqual([keyMessage]);
    expect(visible()).not.toContain(KEY);
  });

  it("is read at the next start and given to every new agent", async () => {
    await setup().controller.setApiKey(KEY);
    const { controller, children, ready } = setup();
    await controller.start();
    ready();
    children[0]?.emit("exit", 1);
    controller.restartAgent();
    ready();

    expect(controller.state.apiKey).toBe("saved");
    expect(children.map((child) => child.sent)).toEqual([
      [keyMessage],
      [keyMessage],
    ]);
  });

  it("stays in memory only where it cannot be protected", async () => {
    await writeFile(file, "an older key");
    const { controller } = setup({ isPlainText: true });
    expect(await controller.setApiKey(KEY)).toEqual({ error: null });
    expect(controller.state.apiKey).toBe("memory");
    await expect(readFile(file)).rejects.toThrow();
  });

  it("does not show up in the error when saving fails", async () => {
    const { controller, visible } = setup({
      crypto: {
        ...crypto,
        encryptStringAsync: (text) =>
          Promise.reject(new Error(`cannot encrypt ${text}`)),
      },
    });
    expect(await controller.setApiKey(KEY)).toEqual({ error: "key-not-saved" });
    expect(controller.state.apiKey).toBe("memory");
    expect(visible()).not.toContain(KEY);
  });

  it("is asked again if the saved one cannot be decrypted", async () => {
    await writeFile(file, "damaged");
    const { controller, visible } = setup({
      crypto: {
        ...crypto,
        decryptStringAsync: () => Promise.reject(new Error("wrong key")),
      },
    });
    await controller.start();
    expect(controller.state.apiKey).toBe("missing");
    expect(visible()).toContain("cannot be decrypted");
  });
});

describe("opening a folder", () => {
  it("is refused without Git", async () => {
    const { controller, ready } = setup();
    await controller.start();
    ready(false);
    expect(controller.state.git).toBe(false);
    expect(await controller.openFolder()).toEqual({ error: "git-missing" });
  });
});
