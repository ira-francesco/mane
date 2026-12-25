import { mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";
import * as z from "zod";
import { resolveInside } from "../safe-path.js";
import { defineTool, readTextFile, ToolError } from "./tool.js";

/**
 * Models write `\n` even for files that use `\r\n`. When every line ending of
 * the file is `\r\n`, the texts of the model are converted to match it.
 */
function matchLineEndings(content: string, text: string): string {
  const onlyCrlf = content.includes("\r\n") && !/(^|[^\r])\n/.test(content);
  return onlyCrlf ? text.replace(/\r?\n/g, "\r\n") : text;
}

export const editFileTool = defineTool(
  "edit_file",
  "Change a text file by replacing old_text with new_text. old_text must appear exactly once: include enough surrounding lines to make it unique. To create a new file, pass an empty old_text.",
  z.strictObject({
    path: z.string().describe("Path relative to the project folder"),
    old_text: z
      .string()
      .describe("Exact text to replace, or empty to create a new file"),
    new_text: z
      .string()
      .describe("Text that takes its place, or the content of the new file"),
  }),
  async (root, { path, old_text, new_text }) => {
    const file = await resolveInside(root, path);
    // The real name of the file, so that one file has one name in the history.
    const name = relative(await realpath(root), file)
      .split(sep)
      .join("/");

    if (old_text === "") {
      await mkdir(dirname(file), { recursive: true });
      // `wx` fails if the file exists: an existing file is never overwritten.
      await writeFile(file, new_text, { flag: "wx" }).catch(
        (error: unknown) => {
          if (
            error instanceof Error &&
            "code" in error &&
            error.code === "EEXIST"
          ) {
            throw new ToolError(
              `${path} already exists: pass the old_text to replace`,
            );
          }
          throw error;
        },
      );
      return {
        content: `Created ${name}`,
        edit: { path: name, before: null, after: new_text },
      };
    }

    const before = await readTextFile(file, path);
    const search = matchLineEndings(before, old_text);
    const replacement = matchLineEndings(before, new_text);

    const start = before.indexOf(search);
    if (start === -1) throw new ToolError(`old_text was not found in ${path}`);
    // Searching from the next character also counts overlapping occurrences.
    if (before.includes(search, start + 1)) {
      throw new ToolError(
        `old_text appears more than once in ${path}: include more lines`,
      );
    }
    if (search === replacement)
      throw new ToolError("old_text and new_text are the same");

    // Not `String.replace`, which gives `$` in the new text a special meaning.
    const after =
      before.slice(0, start) +
      replacement +
      before.slice(start + search.length);
    await writeFile(file, after);
    return { content: `Edited ${name}`, edit: { path: name, before, after } };
  },
);
