import { readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import * as z from "zod";
import { isUnsupportedName, protectedReason } from "../exclusions.js";
import { excludedIds, fileId } from "./excluded.js";
import { decodeText, defineTool, stripBom, ToolError } from "./tool.js";

export const MAX_RESULTS = 50;
const MAX_LINE_LENGTH = 200;

/** A long line (minified code, data) is cut to the part around the match. */
function excerpt(line: string, match: number): string {
  if (line.length <= MAX_LINE_LENGTH) return line;
  const start = Math.max(
    0,
    Math.min(match - 50, line.length - MAX_LINE_LENGTH),
  );
  const end = start + MAX_LINE_LENGTH;
  return `${start > 0 ? "…" : ""}${line.slice(start, end)}${end < line.length ? "…" : ""}`;
}

/**
 * Text files in a stable order. Links, protected files and the ones switched off
 * are never opened.
 */
async function* textFiles(
  root: string,
  hidden: ReadonlySet<string>,
  prefix = "",
): AsyncGenerator<{ path: string; text: string }> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : 1));

  for (const entry of entries) {
    if (protectedReason(entry.name) !== null || isUnsupportedName(entry.name))
      continue;
    const path = prefix + entry.name;
    if (entry.isDirectory()) yield* textFiles(root, hidden, `${path}/`);
    else if (entry.isFile()) {
      if (hidden.size > 0 && hidden.has(await fileId(join(root, path)))) {
        continue;
      }
      const text = decodeText(await readFile(join(root, path)));
      if (text !== null) yield { path, text };
    }
  }
}

export const searchTool = defineTool(
  "search",
  "Search the text files of the project for a piece of text. Plain text, not a regular expression, case-sensitive. Returns up to 50 matching lines as path:line: text.",
  z.strictObject({
    query: z
      .string()
      .min(1)
      .regex(/^[^\r\n]*$/, "Search for a single line")
      .describe("The exact text to look for"),
  }),
  async (root, { query }, excluded) => {
    if (excluded.queries.includes(query)) {
      throw new ToolError("This search is not available");
    }
    const hidden = await excludedIds(root, excluded.files);
    const results: string[] = [];
    for await (const { path, text } of textFiles(
      await realpath(root),
      hidden,
    )) {
      for (const [index, line] of stripBom(text).split(/\r?\n/).entries()) {
        const match = line.indexOf(query);
        if (match === -1) continue;
        if (results.length === MAX_RESULTS) {
          results.push(
            `(only the first ${String(MAX_RESULTS)} results are shown)`,
          );
          return { content: results.join("\n") };
        }
        results.push(`${path}:${String(index + 1)}: ${excerpt(line, match)}`);
      }
    }
    return { content: results.length > 0 ? results.join("\n") : "No matches." };
  },
);
