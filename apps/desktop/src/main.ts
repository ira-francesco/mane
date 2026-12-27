import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import {
  acceptFileArgumentsSchema,
  answerCloseArgumentsSchema,
  compareBranchArgumentsSchema,
  startTestArgumentsSchema,
  switchBranchArgumentsSchema,
  APP_NAME,
  decideBlockArgumentsSchema,
  IPC,
  noArgumentsSchema,
  openFolderArgumentsSchema,
  previewStepArgumentsSchema,
  readFileArgumentsSchema,
  readStepArgumentsSchema,
  restartFromArgumentsSchema,
  sendMessageArgumentsSchema,
  setApiKeyArgumentsSchema,
  useDiskFileArgumentsSchema,
  writeFileArgumentsSchema,
} from "@mane/shared";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  safeStorage,
  session,
  shell,
  utilityProcess,
  type IpcMainInvokeEvent,
} from "electron";
import { ApiKeyStore } from "./api-key.js";
import { AppController } from "./app-controller.js";
import {
  APP_SCHEME,
  APP_URL,
  DEV_SERVER_URL,
  isAppUrl,
  resolveAppFile,
} from "./app-url.js";
import { contentSecurityPolicy } from "./csp.js";
import { commandRegistry } from "./ipc.js";

/** The package holds the interface beside `dist`: see electron-builder.yml. */
const UI_ROOT = join(
  import.meta.dirname,
  app.isPackaged ? "../ui" : "../../ui/dist/ui/browser",
);
const PRELOAD = join(import.meta.dirname, "preload.cjs");
const AGENT = join(import.meta.dirname, "agent-process.js");

/**
 * Once installed, Windows takes the icon from the program and Linux needs it
 * here too. macOS has no icon in the window.
 */
function windowIcon(): { icon?: string } {
  if (app.isPackaged) {
    return process.platform === "linux"
      ? { icon: join(import.meta.dirname, "../512x512.png") }
      : {};
  }
  const file = process.platform === "win32" ? "icon.ico" : "png/512x512.png";
  return { icon: join(import.meta.dirname, "../../../brand", file) };
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

// The development server is accepted only when running from the source code.
const devUrl =
  !app.isPackaged && process.env.MANE_DEV_URL === DEV_SERVER_URL
    ? DEV_SERVER_URL
    : null;

// A fake model with a script, to try the app without costs: never when packaged.
const fakeModel = app.isPackaged ? undefined : process.env.MANE_FAKE_MODEL;

let window: BrowserWindow | null = null;
/** Set once closing was agreed, so that it is not asked again. */
let mayClose = false;
/** True if the whole app is quitting, not only its window. */
let quitting = false;

function closeNow(): void {
  mayClose = true;
  if (quitting) app.quit();
  else window?.close();
}

/** The question is in the page: it must be seen to be answered. */
function showWindow(): void {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

const logError = (message: string): void => {
  console.error(message);
};

async function chooseFolder(): Promise<string | null> {
  if (!window) return null;
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    properties: ["openDirectory"],
  });
  return canceled ? null : (filePaths[0] ?? null);
}

function createController(): AppController {
  const dataDir = app.getPath("userData");
  return new AppController({
    keys: new ApiKeyStore({
      file: join(dataDir, "api-key.bin"),
      crypto: safeStorage,
      isPlainText: () =>
        process.platform === "linux" &&
        safeStorage.getSelectedStorageBackend() === "basic_text",
      logError,
    }),
    spawnAgent: () =>
      utilityProcess.fork(AGENT, fakeModel ? [dataDir, fakeModel] : [dataDir], {
        serviceName: "mane-agent",
      }),
    chooseFolder,
    publish: (state) => {
      if (window && !window.isDestroyed()) {
        window.webContents.send(IPC.state, state);
      }
    },
    logError,
  });
}

// Must run before the app is ready.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

async function serveAppFile(request: Request): Promise<Response> {
  const file = resolveAppFile(UI_ROOT, request.url);
  const type = file ? CONTENT_TYPES[extname(file)] : undefined;
  if (!file || !type) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(file), {
      headers: {
        "Content-Type": type,
        "Content-Security-Policy": contentSecurityPolicy(null),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error(`Cannot serve ${request.url}: ${String(error)}`);
    return new Response(null, { status: 404 });
  }
}

const handle = commandRegistry<IpcMainInvokeEvent>({
  register: (channel, listener) => {
    ipcMain.handle(channel, listener);
  },
  senderOf: ({ senderFrame }) => ({
    isMainFrame:
      senderFrame !== null && senderFrame === window?.webContents.mainFrame,
    url: senderFrame?.url ?? "",
  }),
  devUrl,
});

function openExternal(url: string): void {
  if (URL.canParse(url) && new URL(url).protocol === "https:") {
    void shell.openExternal(url);
  }
}

async function createWindow(controller: AppController): Promise<void> {
  window = new BrowserWindow({
    title: APP_NAME,
    ...windowIcon(),
    width: 1200,
    height: 800,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  const contents = window.webContents;
  window.on("close", (event) => {
    // A page that crashed cannot ask anything.
    if (mayClose || contents.isCrashed() || controller.canClose()) return;
    event.preventDefault();
    void controller.requestClose().then((may) => {
      if (may) closeNow();
      else if (controller.state.closing) showWindow();
    });
  });
  window.on("closed", () => {
    window = null;
    mayClose = false;
    // On macOS the app goes on without a window: the next one starts afresh.
    controller.resetClose();
  });
  window.webContents.on("will-navigate", (event) => {
    // Reloading our own page is fine, going anywhere else is not.
    if (isAppUrl(event.url, devUrl)) return;
    event.preventDefault();
    openExternal(event.url);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  await window.loadURL(devUrl ?? APP_URL);
}

async function start(): Promise<void> {
  await app.whenReady();
  protocol.handle(APP_SCHEME, serveAppFile);
  // The interface needs no browser permission (camera, location and so on).
  session.defaultSession.setPermissionRequestHandler((_c, _p, callback) => {
    callback(false);
  });
  if (devUrl) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [contentSecurityPolicy(devUrl)],
        },
      });
    });
  }
  const controller = createController();
  app.on("will-quit", () => {
    controller.stop();
  });
  handle(IPC.getState, noArgumentsSchema, () => controller.state);
  handle(IPC.restartAgent, noArgumentsSchema, () => {
    controller.restartAgent();
  });
  handle(IPC.setApiKey, setApiKeyArgumentsSchema, (key) =>
    controller.setApiKey(key),
  );
  handle(IPC.openFolder, openFolderArgumentsSchema, (discard) =>
    controller.openFolder(discard),
  );
  handle(IPC.listFiles, noArgumentsSchema, () => controller.listFiles());
  handle(IPC.readFile, readFileArgumentsSchema, (path) =>
    controller.readFile(path),
  );
  handle(IPC.writeFile, writeFileArgumentsSchema, (path, before, text) =>
    controller.writeFile(path, before, text),
  );
  handle(IPC.readStep, readStepArgumentsSchema, (stepId) =>
    controller.readStep(stepId),
  );
  handle(IPC.previewStep, previewStepArgumentsSchema, (stepId, changes) =>
    controller.previewStep(stepId, changes),
  );
  handle(IPC.sendMessage, sendMessageArgumentsSchema, (message) =>
    controller.sendMessage(message),
  );
  handle(
    IPC.restartFrom,
    restartFromArgumentsSchema,
    (stepId, changes, confirmed) =>
      controller.restartFrom(stepId, changes, confirmed),
  );
  handle(IPC.switchBranch, switchBranchArgumentsSchema, (tipId, confirmed) =>
    controller.switchBranch(tipId, confirmed),
  );
  handle(IPC.compareBranch, compareBranchArgumentsSchema, (tipId) =>
    controller.compareBranch(tipId),
  );
  handle(IPC.cancelTurn, noArgumentsSchema, () => {
    controller.cancelTurn();
  });
  handle(IPC.startTest, startTestArgumentsSchema, (stepId, itemId, rule) =>
    controller.startTest(stepId, itemId, rule),
  );
  handle(IPC.cancelTest, noArgumentsSchema, () => {
    controller.cancelTest();
  });
  handle(IPC.listChanges, noArgumentsSchema, () => controller.listChanges());
  handle(
    IPC.decideBlock,
    decideBlockArgumentsSchema,
    (path, blockId, decision) =>
      controller.decideBlock(path, blockId, decision),
  );
  handle(IPC.acceptFile, acceptFileArgumentsSchema, (path, blockIds) =>
    controller.acceptFile(path, blockIds),
  );
  handle(IPC.useDiskFile, useDiskFileArgumentsSchema, (path) =>
    controller.useDiskFile(path),
  );
  handle(IPC.answerClose, answerCloseArgumentsSchema, (close) => {
    if (close) {
      closeNow();
      return;
    }
    quitting = false;
    controller.resetClose();
  });
  app.on("activate", () => {
    if (!window) void createWindow(controller);
  });
  await controller.start();
  await createWindow(controller);
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
app.on("before-quit", () => {
  quitting = true;
});

start().catch((error: unknown) => {
  console.error(error);
  app.exit(1);
});
