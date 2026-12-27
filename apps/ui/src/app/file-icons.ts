import { FILE_ICON_SHAPES, type FileIcon } from "../file-icons/shapes";

/** Files known by their whole name, which says more than the extension. */
const BY_NAME = new Map<string, FileIcon>([
  ["package.json", "npm"],
  ["package-lock.json", "npm"],
  [".npmrc", "npm"],
  [".gitignore", "git"],
  [".gitattributes", "git"],
  [".gitmodules", "git"],
  ["dockerfile", "docker"],
  [".dockerignore", "docker"],
  ["license", "license"],
  ["license.md", "license"],
  ["license.txt", "license"],
  [".env", "config"],
  [".editorconfig", "config"],
]);

const BY_EXTENSION = new Map<string, FileIcon>([
  ["ts", "typescript"],
  ["mts", "typescript"],
  ["cts", "typescript"],
  ["js", "javascript"],
  ["mjs", "javascript"],
  ["cjs", "javascript"],
  ["tsx", "react"],
  ["jsx", "react"],
  ["json", "json"],
  ["jsonc", "json"],
  ["html", "html"],
  ["htm", "html"],
  ["css", "css"],
  ["scss", "sass"],
  ["sass", "sass"],
  ["less", "less"],
  ["md", "markdown"],
  ["mdx", "markdown"],
  ["py", "python"],
  ["java", "java"],
  ["rs", "rust"],
  ["png", "image"],
  ["jpg", "image"],
  ["jpeg", "image"],
  ["gif", "image"],
  ["webp", "image"],
  ["ico", "image"],
  ["svg", "svg"],
  ["yml", "yml"],
  ["yaml", "yml"],
  ["xml", "xml"],
  ["toml", "config"],
  ["ini", "config"],
  ["sh", "shell"],
  ["bash", "shell"],
  ["ps1", "shell"],
  ["sql", "db"],
  ["db", "db"],
  ["sqlite", "db"],
  ["csv", "csv"],
]);

/** The icon for a file name without folders, or `null` for the plain sheet. */
export function fileIcon(name: string): FileIcon | null {
  const lower = name.toLowerCase();
  const known = BY_NAME.get(lower);
  if (known) return known;
  const dot = lower.lastIndexOf(".");
  return dot === -1 ? null : (BY_EXTENSION.get(lower.slice(dot + 1)) ?? null);
}

/** The outline to draw for a file name, or `null` for the plain sheet. */
export function fileShape(name: string): string | null {
  const icon = fileIcon(name);
  return icon && FILE_ICON_SHAPES[icon];
}
