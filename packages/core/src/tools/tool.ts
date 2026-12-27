import type Anthropic from "@anthropic-ai/sdk";
import { readFile, realpath, stat } from "node:fs/promises";
import { relative, sep } from "node:path";
import * as z from "zod";
import type { Excluded } from "./excluded.js";

/** A failure the model can understand and react to. */
export class ToolError extends Error {
  override readonly name = "ToolError";
}

/** A change made by a tool. `path` is relative to the folder, with `/`. */
export interface FileEdit {
  path: string;
  /** `null` for a new file. */
  before: string | null;
  after: string;
}

export interface ToolResult {
  /** The text of the `tool_result` sent back to the model. */
  content: string;
  isError: boolean;
  edit?: FileEdit;
  /** The real name of the file that was read. */
  source?: string;
}

export type ToolOutput = Omit<ToolResult, "isError">;

/** A tool as the Messages API wants it described. */
export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Anthropic.Tool.InputSchema;
}

export interface Tool {
  definition: ToolDefinition;
  /** Validates the input of the model, then runs. */
  run(root: string, input: unknown, excluded: Excluded): Promise<ToolOutput>;
}

export function defineTool<Schema extends z.ZodType>(
  name: string,
  description: string,
  schema: Schema,
  run: (
    root: string,
    input: z.output<Schema>,
    excluded: Excluded,
  ) => Promise<ToolOutput>,
): Tool {
  const inputSchema: Record<string, unknown> = z.toJSONSchema(schema);
  delete inputSchema.$schema;
  if (inputSchema.type !== "object")
    throw new Error(`The input of ${name} must be an object`);
  return {
    definition: {
      name,
      description,
      input_schema: { ...inputSchema, type: "object" },
    },
    async run(root, input, excluded) {
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        throw new ToolError(`Invalid input:\n${z.prettifyError(parsed.error)}`);
      }
      return run(root, parsed.data, excluded);
    },
  };
}

// Keeps a byte order mark, so that editing a file does not remove it.
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** The text of a file, or `null` if it is binary (NUL bytes or not UTF-8). */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return decoder.decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

export function stripBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

/**
 * The real name of a file resolved inside the folder, so that one file has one
 * name in the history.
 */
export async function nameIn(root: string, file: string): Promise<string> {
  return relative(await realpath(root), file)
    .split(sep)
    .join("/");
}

/** Reads an existing text file. `path` is the one to show in error messages. */
export async function readTextFile(
  file: string,
  path: string,
  maxBytes = Number.POSITIVE_INFINITY,
): Promise<string> {
  const stats = await stat(file).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new ToolError(`File not found: ${path}`);
    }
    throw error;
  });
  if (!stats.isFile()) throw new ToolError(`Not a file: ${path}`);
  if (stats.size > maxBytes) {
    throw new ToolError(
      `File too large to read: ${path} (${String(stats.size)} bytes)`,
    );
  }
  const text = decodeText(await readFile(file));
  if (text === null) throw new ToolError(`Binary file: ${path}`);
  return text;
}
