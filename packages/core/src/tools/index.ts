import { UnsafePathError } from "../safe-path.js";
import { NOTHING_EXCLUDED, type Excluded } from "./excluded.js";
import { editFileTool } from "./edit-file.js";
import { readFileTool } from "./read-file.js";
import { searchTool } from "./search.js";
import { ToolError, type ToolDefinition, type ToolResult } from "./tool.js";

export type { Excluded } from "./excluded.js";
export type { FileEdit, ToolDefinition, ToolResult } from "./tool.js";

const tools = [readFileTool, searchTool, editFileTool];

export const toolDefinitions: ToolDefinition[] = tools.map(
  (tool) => tool.definition,
);

/** File system errors caused by the path the model asked for. */
const PATH_ERROR_CODES = new Set(["EISDIR", "ENAMETOOLONG", "ENOTDIR"]);

function isPathError(error: unknown): error is Error {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    PATH_ERROR_CODES.has(error.code)
  );
}

/**
 * Runs a tool asked by the model inside `root`, the working copy. Mistakes of
 * the model come back as an error result; anything else is thrown.
 */
export async function executeTool(
  root: string,
  name: string,
  input: unknown,
  excluded: Excluded = NOTHING_EXCLUDED,
): Promise<ToolResult> {
  const fail = (content: string) => ({ content, isError: true });
  const tool = tools.find((candidate) => candidate.definition.name === name);
  if (!tool) return fail(`Unknown tool: ${name}`);

  try {
    return { ...(await tool.run(root, input, excluded)), isError: false };
  } catch (error) {
    if (error instanceof ToolError || error instanceof UnsafePathError)
      return fail(error.message);
    // The message of Node would show the absolute path of the working copy.
    if (isPathError(error)) return fail("Invalid path");
    throw error;
  }
}
