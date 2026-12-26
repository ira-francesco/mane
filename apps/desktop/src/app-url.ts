import { isAbsolute, join, relative, sep } from "node:path";

export const APP_SCHEME = "app";
export const APP_HOST = "bundle";
export const APP_URL = `${APP_SCHEME}://${APP_HOST}/`;
/** The only address accepted in development: the local Angular server. */
export const DEV_SERVER_URL = "http://localhost:4200/";

function parseUrl(url: string): URL | null {
  return URL.canParse(url) ? new URL(url) : null;
}

/** True if the address is one of our own pages. */
export function isAppUrl(url: string, devUrl: string | null): boolean {
  const parsed = parseUrl(url);
  if (!parsed) return false;
  const allowed = new URL(devUrl ?? APP_URL);
  return parsed.protocol === allowed.protocol && parsed.host === allowed.host;
}

/** The file to serve for an `app://` address, or null if it is not allowed. */
export function resolveAppFile(root: string, url: string): string | null {
  const parsed = parseUrl(url);
  if (parsed?.protocol !== `${APP_SCHEME}:` || parsed.host !== APP_HOST) {
    return null;
  }
  let path: string;
  try {
    path = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (path.includes("\0")) return null;
  const file = join(root, path === "/" ? "index.html" : path);
  const fromRoot = relative(root, file);
  const outside =
    fromRoot === ".." ||
    fromRoot.startsWith(`..${sep}`) ||
    isAbsolute(fromRoot);
  return outside ? null : file;
}
