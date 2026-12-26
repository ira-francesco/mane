// The text of the parts of a saved request. It is always taken from the request
// itself, so what is shown is what the model received.
import type { StepContext } from "@mane/shared";
import { visibleText } from "./visible-text";

type Path = NonNullable<StepContext["items"][number]["path"]>;

/** The keys looked for here. Nothing is assumed about their values. */
interface Known {
  type?: unknown;
  text?: unknown;
  content?: unknown;
  name?: unknown;
  input?: unknown;
}

function isObject(value: unknown): value is Known & Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const json = (value: unknown): string =>
  value === undefined ? "" : JSON.stringify(value, null, 2);

function blockText(block: unknown): string {
  if (isObject(block)) {
    if (block.type === "text" && typeof block.text === "string") {
      return block.text;
    }
    if (block.type === "tool_use" && typeof block.name === "string") {
      return `${block.name} ${json(block.input)}`;
    }
  }
  return json(block);
}

/** What one part of the request says. Empty if the part is not there. */
export function partText(request: unknown, path: Path | null): string {
  if (path === null) return "";
  const part = path.reduce<unknown>(
    (value, key) => (isObject(value) ? value[key] : undefined),
    request,
  );
  if (!isObject(part)) return json(part);
  const content = part.content ?? part.text;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map(blockText).join("\n\n");
  return json(part);
}

/** Everything that is not a message: model, parameters and tools. */
export function settingsText(request: unknown): string {
  if (!isObject(request)) return json(request);
  return json(
    Object.fromEntries(
      Object.entries(request).filter(
        ([key]) => key !== "system" && key !== "messages",
      ),
    ),
  );
}

export function requestText(request: unknown): string {
  return json(request);
}

/** Many lines at once, with the hidden characters of each spelled out. */
export function visibleLines(text: string): string {
  return text.split(/\r?\n/).map(visibleText).join("\n");
}
