import { noArgumentsSchema } from "@mane/shared";
import { isAppUrl } from "./app-url.js";

export class RejectedMessageError extends Error {
  override name = "RejectedMessageError";
}

/** What the main process knows about who sent a message. */
export interface MessageSender {
  /** True if the message comes from the top frame of the app window. */
  isMainFrame: boolean;
  url: string;
}

export interface CommandsOptions<Event> {
  /** `ipcMain.handle`, or a fake one in the tests. */
  register: (
    channel: string,
    listener: (event: Event, ...args: unknown[]) => unknown,
  ) => void;
  senderOf: (event: Event) => MessageSender;
  devUrl: string | null;
}

/**
 * Returns the only way to add a command: it runs the command only for a message
 * that comes from our page and has no arguments, and throws otherwise.
 */
export function commandRegistry<Event>(options: CommandsOptions<Event>) {
  return (channel: string, command: () => unknown): void => {
    options.register(channel, (event, ...args) => {
      const sender = options.senderOf(event);
      if (!sender.isMainFrame || !isAppUrl(sender.url, options.devUrl)) {
        throw new RejectedMessageError("Message from an unknown sender.");
      }
      if (!noArgumentsSchema.safeParse(args).success) {
        throw new RejectedMessageError("Invalid message.");
      }
      return command();
    });
  };
}
