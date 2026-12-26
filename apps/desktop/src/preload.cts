// A sandboxed preload cannot use ES modules nor load other files: it is one
// CommonJS file that imports only `electron`. Shared code is used for types.
import electron = require("electron");
import type * as Shared from "@mane/shared" with {
  "resolution-mode": "import",
};

// The compiler fails if these names differ from the ones in @mane/shared.
const channels: typeof Shared.IPC = {
  getState: "app:get-state",
  restartAgent: "agent:restart",
  setApiKey: "app:set-api-key",
  openFolder: "app:open-folder",
  listFiles: "app:list-files",
  readFile: "app:read-file",
  sendMessage: "app:send-message",
  cancelTurn: "app:cancel-turn",
  state: "app:state",
};

const { contextBridge, ipcRenderer } = electron;

const api: Shared.PreloadApi = {
  getState: () => ipcRenderer.invoke(channels.getState),
  restartAgent: () => ipcRenderer.invoke(channels.restartAgent),
  setApiKey: (apiKey) => ipcRenderer.invoke(channels.setApiKey, apiKey),
  openFolder: () => ipcRenderer.invoke(channels.openFolder),
  listFiles: () => ipcRenderer.invoke(channels.listFiles),
  readFile: (path) => ipcRenderer.invoke(channels.readFile, path),
  sendMessage: (message) => ipcRenderer.invoke(channels.sendMessage, message),
  cancelTurn: () => ipcRenderer.invoke(channels.cancelTurn),
  onState: (listener) => {
    const forward = (_event: unknown, state: unknown): void => {
      listener(state);
    };
    ipcRenderer.on(channels.state, forward);
    return () => {
      ipcRenderer.removeListener(channels.state, forward);
    };
  },
};

contextBridge.exposeInMainWorld("agentApi", api);
