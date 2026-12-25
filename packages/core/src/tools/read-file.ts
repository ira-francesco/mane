import * as z from "zod";
import { resolveInside } from "../safe-path.js";
import { defineTool, readTextFile, stripBom } from "./tool.js";

export const MAX_READ_BYTES = 200 * 1024;

export const readFileTool = defineTool(
  "read_file",
  "Read a text file of the project. Returns its exact content, without line numbers. Files over 200 KB and binary files cannot be read.",
  z.strictObject({
    path: z
      .string()
      .describe("Path relative to the project folder, for example src/app.ts"),
  }),
  async (root, { path }) => {
    const file = await resolveInside(root, path);
    return {
      content: stripBom(await readTextFile(file, path, MAX_READ_BYTES)),
    };
  },
);
