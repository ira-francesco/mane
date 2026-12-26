// `npm run dev`: compiles on change, serves the interface with reload and
// restarts Electron when the main, preload or agent code changes.
import { spawn, spawnSync } from "node:child_process";
import { watch } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const root = join(import.meta.dirname, "..");
const DEV_URL = "http://localhost:4200/";

// Every program runs without a shell, so that `kill` really stops it.
const tsc = join(
  dirname(require.resolve("typescript/package.json")),
  "bin/tsc",
);
const ng = join(
  dirname(require.resolve("@angular/cli/package.json")),
  "bin/ng.js",
);
/** The `electron` package exports the path of its executable. */
const electron = require("electron");

function node(args, cwd = root) {
  return spawn(process.execPath, args, { cwd, stdio: "inherit" });
}

if (spawnSync(process.execPath, [tsc, "-b"], { stdio: "inherit" }).status) {
  process.exit(1);
}

const children = [
  node([tsc, "-b", "--watch", "--preserveWatchOutput"]),
  node([ng, "serve"], join(root, "apps/ui")),
];
let app = null;
let restarting = false;
let timer;

function stop(code) {
  for (const child of children) child.kill();
  app?.kill();
  process.exit(code);
}

function startApp() {
  app = spawn(electron, [join(root, "apps/desktop")], {
    stdio: "inherit",
    env: { ...process.env, MANE_DEV_URL: DEV_URL },
  });
  app.on("exit", (code) => {
    if (!restarting) stop(code ?? 0);
    restarting = false;
    startApp();
  });
}

async function waitForServer() {
  for (;;) {
    try {
      await fetch(DEV_URL);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
for (const child of children) child.on("exit", (code) => stop(code ?? 1));

await waitForServer();
startApp();

for (const folder of ["apps/desktop/dist", "packages/shared/dist"]) {
  watch(join(root, folder), { recursive: true }, (_event, file) => {
    if (!file?.endsWith("js") || file.endsWith(".test.js")) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!app || restarting) return;
      console.log("Restarting the app…");
      restarting = true;
      app.kill();
    }, 500);
  });
}
