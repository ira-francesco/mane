import { describe, expect, it, vi } from "vitest";
import {
  commandRegistry,
  RejectedMessageError,
  type MessageSender,
} from "./ipc.js";

const ours = { isMainFrame: true, url: "app://bundle/" };

function setup() {
  const command = vi.fn(() => "done");
  let listener:
    ((event: MessageSender, ...args: unknown[]) => unknown) | undefined;
  const handle = commandRegistry<MessageSender>({
    register: (_channel, added) => {
      listener = added;
    },
    senderOf: (event) => event,
    devUrl: null,
  });
  handle("test", command);
  const send = (sender: MessageSender, ...args: unknown[]) =>
    listener?.(sender, ...args);
  return { command, send };
}

describe("commandRegistry", () => {
  it("runs a command sent by our page", () => {
    const { send } = setup();
    expect(send(ours)).toBe("done");
  });

  it.each([
    ["another site", { ...ours, url: "https://example.com/" }, []],
    ["a frame inside the page", { ...ours, isMainFrame: false }, []],
    ["our page with unexpected data", ours, [{ command: "anything" }]],
  ])("rejects a message from %s", (_name, sender, args) => {
    const { command, send } = setup();
    expect(() => send(sender, ...args)).toThrow(RejectedMessageError);
    expect(command).not.toHaveBeenCalled();
  });
});
