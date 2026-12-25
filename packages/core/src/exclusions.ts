/**
 * Rules for the names the agent must never see or touch. They are shared by the
 * working copy and by `resolveInside`, so the two cannot drift apart.
 * Matching ignores case because Windows and macOS file systems usually do.
 */

export type ProtectedReason = "git" | "dependencies" | "secret";

const SECRET_NAMES = [/^\.env/, /\.pem$/, /\.key$/, /^id_rsa/, /^\.npmrc$/];

export function protectedReason(name: string): ProtectedReason | null {
  const lower = name.toLowerCase();
  if (lower === ".git") return "git";
  if (lower === "node_modules") return "dependencies";
  if (SECRET_NAMES.some((pattern) => pattern.test(lower))) return "secret";
  return null;
}

const FORBIDDEN_CHARACTERS = /[<>:"|?*\\/\p{Cc}]/u;
const WINDOWS_DEVICE =
  /^(con|prn|aux|nul|conin\$|conout\$|com\d|lpt\d)(\..*)?$/i;

/**
 * Names that Windows reads differently from how they are written: `:` opens an
 * alternate data stream, a trailing dot or space is dropped (so `.env.` opens
 * `.env`), and device names are not files. Rejected on every system, so a path
 * behaves the same everywhere.
 */
export function isUnsupportedName(name: string): boolean {
  return (
    FORBIDDEN_CHARACTERS.test(name) ||
    name.endsWith(".") ||
    name.endsWith(" ") ||
    WINDOWS_DEVICE.test(name)
  );
}
