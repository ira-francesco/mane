import type { ContextItem, ItemChange, Step } from "@mane/shared";
import {
  buildRequest,
  traceRequest,
  type RequestParams,
  type RequestPath,
} from "./model/build-request.js";
import type { Excluded } from "./tools/index.js";
import type { MessageRequest } from "./model/model-client.js";

export interface ItemPart {
  itemId: string;
  /** Where the item is in the request, or `null` if it left nothing there. */
  path: RequestPath | null;
  /** An estimate: see `describeContext`. `null` without an answer of the API. */
  tokens: number | null;
  /** What would be left of the item if it were off; `null` if it cannot be. */
  traces: Traces | null;
}

export interface Traces {
  /** The model wrote after reading it. */
  model: boolean;
  /** Ids of the search results that show lines of this file. */
  searches: string[];
}

/**
 * A copy of the items with the changes of the user. The original text stays in
 * `content`. Whether a change is allowed is checked by `buildRequest`.
 */
export function applyChanges(
  items: readonly ContextItem[],
  changes: readonly ItemChange[],
): ContextItem[] {
  const byId = new Map(changes.map((change) => [change.itemId, change]));
  if (byId.size !== changes.length) throw new Error("An item changed twice");
  // A file is switched as a whole: another read of it would still show it.
  for (const item of items) {
    const change = byId.get(item.id);
    if (item.kind !== "file" || !change || change.state === "edited") continue;
    for (const other of items) {
      if (other.kind !== "file" || other.source !== item.source) continue;
      if (byId.has(other.id)) continue;
      byId.set(other.id, { itemId: other.id, state: change.state });
    }
  }
  const changed = items.map((item): ContextItem => {
    const change = byId.get(item.id);
    if (!change) return item;
    byId.delete(item.id);
    const rest = { ...item };
    delete rest.editedText;
    return change.state === "edited"
      ? { ...rest, state: "edited", editedText: change.text }
      : { ...rest, state: change.state };
  });
  if (byId.size > 0) {
    throw new Error(`Unknown items: ${[...byId.keys()].join(", ")}`);
  }
  return changed;
}

/** What the items of a step keep the tools from giving back. */
export function excludedFrom(items: readonly ContextItem[]): Excluded {
  const off = (kind: ContextItem["kind"]) =>
    items
      .filter((item) => item.kind === kind && item.state === "off")
      .map((item) => item.source);
  return { files: off("file"), queries: off("search") };
}

/** Whether the text of a search result has lines of a file. */
function showsLinesOf(result: unknown, path: string): boolean {
  if (typeof result !== "string") return false;
  return result
    .split("\n")
    .some(
      (line) =>
        line.startsWith(`${path}:`) &&
        /^\d+: /.test(line.slice(path.length + 1)),
    );
}

function tracesOf(
  items: readonly ContextItem[],
  item: ContextItem,
): Traces | null {
  if (item.kind !== "file" && item.kind !== "search") return null;
  const isFile = item.kind === "file";
  const first = isFile
    ? items.findIndex(
        (one) => one.kind === "file" && one.source === item.source,
      )
    : items.indexOf(item);
  return {
    model: items.slice(first + 1).some((one) => one.kind === "assistant"),
    searches: isFile
      ? items
          .filter(
            (one) =>
              one.kind === "search" && showsLinesOf(one.content, item.source),
          )
          .map((one) => one.id)
      : [],
  };
}

/** The request a saved step would have with some changes. */
export function previewRequest(
  step: Pick<Step, "items" | "request">,
  changes: readonly ItemChange[],
): MessageRequest {
  return buildRequest(
    applyChanges(step.items, changes),
    step.request as RequestParams,
  );
}

/** What the model had in front of it in one step, and how big each part was. */
export interface RequestParts {
  /** One for each item of the step, in the same order. */
  items: ItemPart[];
  /** Tools and parameters: the same for the whole session, never switched off. */
  settings: { tokens: number | null };
}

/** How much text the model reads in a value, in characters. */
function textSize(value: unknown): number {
  if (typeof value === "string") return value.length;
  if (Array.isArray(value)) {
    return value.reduce<number>((sum, part) => sum + textSize(part), 0);
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).reduce(
      (sum, [key, part]) => sum + key.length + textSize(part),
      0,
    );
  }
  return 0; // Numbers and the like: too short to matter.
}

/** Splits a whole number in proportion. The parts always add up to it. */
function share(total: number, sizes: number[]): number[] {
  const all = sizes.reduce((sum, size) => sum + size, 0);
  let size = 0;
  let given = 0;
  return sizes.map((part) => {
    size += part;
    const upToHere = all === 0 ? 0 : Math.round((total * size) / all);
    const tokens = upToHere - given;
    given = upToHere;
    return tokens;
  });
}

export function valueAt(request: unknown, path: RequestPath): unknown {
  return path.reduce<unknown>(
    (value, key) => (value as Record<string | number, unknown>)[key],
    request,
  );
}

/**
 * Links every item of a saved step to its place in the request. The API gives
 * only the tokens of the whole request: they are split by length of the text,
 * so the total is exact and each part is an estimate.
 */
export function describeContext(
  step: Pick<Step, "id" | "items" | "request" | "usage">,
): RequestParts {
  const saved = step.request as RequestParams;
  const { request, places } = traceRequest(step.items, saved);
  // Otherwise the places could point at something else.
  if (JSON.stringify(request) !== JSON.stringify(step.request)) {
    throw new Error(`The request of step ${step.id} does not match its items`);
  }

  const paths = step.items.map((item) => places.get(item.id) ?? null);
  const sizes = [
    textSize(saved.tools),
    ...paths.map((path) => (path ? textSize(valueAt(request, path)) : 0)),
  ];
  const tokens = step.usage && share(step.usage.inputTokens, sizes);
  return {
    items: step.items.map((item, index) => ({
      itemId: item.id,
      path: paths[index] ?? null,
      tokens: tokens?.[index + 1] ?? null,
      traces: tracesOf(step.items, item),
    })),
    settings: { tokens: tokens?.[0] ?? null },
  };
}
