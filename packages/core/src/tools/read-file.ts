import * as z from "zod";
import { resolveInside } from "../safe-path.js";
import { excludedIds, fileId } from "./excluded.js";
import {
  defineTool,
  nameIn,
  readTextFile,
  stripBom,
  ToolError,
} from "./tool.js";

export const MAX_READ_BYTES = 200 * 1024;

export const readFileTool = defineTool(
  "read_file",
  "Read a text file of the project. Returns its exact content, without line numbers. Files over 200 KB and binary files cannot be read.",
  z.strictObject({
    path: z
      .string()
      .describe("Path relative to the project folder, for example src/app.ts"),
  }),
  async (root, { path }, excluded) => {
    const file = await resolveInside(root, path);
    const hidden = await excludedIds(root, excluded.files);
    // A file that is not there fails below, with its own message.
    const id = hidden.size > 0 ? await fileId(file).catch(() => null) : null;
    if (id !== null && hidden.has(id)) {
      throw new ToolError(`This file is not available: ${path}`);
    }
    const text = await readTextFile(file, path, MAX_READ_BYTES);
    return { content: stripBom(text), source: await nameIn(root, file) };
  },
);
