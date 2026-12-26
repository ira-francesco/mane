import { setApiKeyArgumentsSchema } from "@mane/shared";
import { describe, expect, it, vi } from "vitest";
import {
  commandRegistry,
  RejectedMessageError,
  type MessageSender,
} from "./ipc.js";

const ours = { isMainFrame: true, url: "app://bundle/" };
const KEY = "sk-test-FAKE-0123456789";

function setup() {
  const command = vi.fn((key: string) => key.length);
  let listener:
    ((event: MessageSender, ...args: unknown[]) => unknown) | undefined;
  const handle = commandRegistry<MessageSender>({
    register: (_channel, added) => {
      listener = added;
    },
    senderOf: (event) => event,
    devUrl: null,
  });
  handle("test", setApiKeyArgumentsSchema, command);
  const send = (sender: MessageSender, ...args: unknown[]) =>
    listener?.(sender, ...args);
  return { command, send };
}

describe("commandRegistry", () => {
  it("runs a command sent by our page, with the checked arguments", () => {
    const { command, send } = setup();
    send(ours, `  ${KEY}\n`);
    expect(command).toHaveBeenCalledWith(KEY);
  });

  it.each([
    ["another site", { ...ours, url: "https://example.com/" }, [KEY]],
    ["a frame inside the page", { ...ours, isMainFrame: false }, [KEY]],
    ["our page with missing data", ours, []],
    ["our page with unexpected data", ours, [{ command: "anything" }]],
    ["our page with a key that has spaces", ours, ["sk-test FAKE value"]],
  ])("rejects a message from %s", (_name, sender, args) => {
    const { command, send } = setup();
    expect(() => send(sender, ...args)).toThrow(RejectedMessageError);
    expect(command).not.toHaveBeenCalled();
  });
});
