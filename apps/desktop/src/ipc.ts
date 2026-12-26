import type * as z from "zod";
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
 * that comes from our page with the expected arguments, and throws otherwise.
 * The errors never repeat what was received: it could be the API key.
 */
export function commandRegistry<Event>(options: CommandsOptions<Event>) {
  return <Args extends unknown[]>(
    channel: string,
    schema: z.ZodType<Args>,
    command: (...args: Args) => unknown,
  ): void => {
    options.register(channel, (event, ...args) => {
      const sender = options.senderOf(event);
      if (!sender.isMainFrame || !isAppUrl(sender.url, options.devUrl)) {
        throw new RejectedMessageError("Message from an unknown sender.");
      }
      const parsed = schema.safeParse(args);
      if (!parsed.success) {
        throw new RejectedMessageError("Invalid message.");
      }
      return command(...parsed.data);
    });
  };
}
