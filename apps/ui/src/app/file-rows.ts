import type { FileChange } from "@mane/shared";

/** One visible line of the file tree. */
export interface FileRow {
  /** Path of the file or folder, with `/`. */
  path: string;
  name: string;
  depth: number;
  folder: boolean;
}

/**
 * The visible lines, folders first at every level. `open` holds the paths of
 * the folders that show their content.
 */
export function fileRows(
  files: readonly string[],
  open: ReadonlySet<string>,
): FileRow[] {
  const rows: FileRow[] = [];
  const addLevel = (
    paths: readonly string[],
    prefix: string,
    depth: number,
  ) => {
    const folders = new Map<string, string[]>();
    const names: string[] = [];
    for (const path of paths) {
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash === -1) {
        names.push(rest);
        continue;
      }
      const name = rest.slice(0, slash);
      const inside = folders.get(name);
      if (inside) inside.push(path);
      else folders.set(name, [path]);
    }
    for (const name of [...folders.keys()].sort()) {
      const path = prefix + name;
      rows.push({ path, name, depth, folder: true });
      if (open.has(path)) {
        addLevel(folders.get(name) ?? [], `${path}/`, depth + 1);
      }
    }
    for (const name of names.sort()) {
      rows.push({ path: prefix + name, name, depth, folder: false });
    }
  };
  addLevel(files, "", 0);
  return rows;
}

/** The folders that lead to a file, from the outside. */
export function foldersOf(path: string): string[] {
  const names = path.split("/").slice(0, -1);
  return names.map((_name, index) => names.slice(0, index + 1).join("/"));
}

/** How many lines of a file are still to decide. */
export function countLines(change: Pick<FileChange, "blocks">): {
  added: number;
  removed: number;
} {
  const sum = (side: "added" | "removed") =>
    change.blocks.reduce((total, block) => total + block[side].length, 0);
  return { added: sum("added"), removed: sum("removed") };
}
