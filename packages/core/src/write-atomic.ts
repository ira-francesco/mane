import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** Writes a temporary file beside the target, then renames it over it. */
export async function writeAtomic(
  file: string,
  content: Buffer,
): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const mode = await lstat(file).then(
    (stats) => stats.mode,
    (error: unknown) => {
      if (isMissing(error)) return null;
      throw error;
    },
  );
  const temporary = join(dirname(file), `.mane-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { flag: "wx" });
    if (mode !== null) await chmod(temporary, mode);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
