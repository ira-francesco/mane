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
  writeFile: "app:write-file",
  readStep: "app:read-step",
  previewStep: "app:preview-step",
  sendMessage: "app:send-message",
  restartFrom: "app:restart-from",
  switchBranch: "app:switch-branch",
  compareBranch: "app:compare-branch",
  cancelTurn: "app:cancel-turn",
  startTest: "app:start-test",
  cancelTest: "app:cancel-test",
  listChanges: "app:list-changes",
  decideBlock: "app:decide-block",
  acceptFile: "app:accept-file",
  useDiskFile: "app:use-disk-file",
  answerClose: "app:answer-close",
  state: "app:state",
};

const { contextBridge, ipcRenderer } = electron;

const api: Shared.PreloadApi = {
  getState: () => ipcRenderer.invoke(channels.getState),
  restartAgent: () => ipcRenderer.invoke(channels.restartAgent),
  setApiKey: (apiKey) => ipcRenderer.invoke(channels.setApiKey, apiKey),
  openFolder: (discard) => ipcRenderer.invoke(channels.openFolder, discard),
  listFiles: () => ipcRenderer.invoke(channels.listFiles),
  readFile: (path) => ipcRenderer.invoke(channels.readFile, path),
  writeFile: (path, before, text) =>
    ipcRenderer.invoke(channels.writeFile, path, before, text),
  readStep: (stepId) => ipcRenderer.invoke(channels.readStep, stepId),
  previewStep: (stepId, changes) =>
    ipcRenderer.invoke(channels.previewStep, stepId, changes),
  sendMessage: (message) => ipcRenderer.invoke(channels.sendMessage, message),
  restartFrom: (stepId, changes, confirmed) =>
    ipcRenderer.invoke(channels.restartFrom, stepId, changes, confirmed),
  switchBranch: (tipId, confirmed) =>
    ipcRenderer.invoke(channels.switchBranch, tipId, confirmed),
  compareBranch: (tipId) => ipcRenderer.invoke(channels.compareBranch, tipId),
  cancelTurn: () => ipcRenderer.invoke(channels.cancelTurn),
  startTest: (stepId, itemId, rule) =>
    ipcRenderer.invoke(channels.startTest, stepId, itemId, rule),
  cancelTest: () => ipcRenderer.invoke(channels.cancelTest),
  listChanges: () => ipcRenderer.invoke(channels.listChanges),
  decideBlock: (path, blockId, decision) =>
    ipcRenderer.invoke(channels.decideBlock, path, blockId, decision),
  acceptFile: (path, blockIds) =>
    ipcRenderer.invoke(channels.acceptFile, path, blockIds),
  useDiskFile: (path) => ipcRenderer.invoke(channels.useDiskFile, path),
  answerClose: (close) => ipcRenderer.invoke(channels.answerClose, close),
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
