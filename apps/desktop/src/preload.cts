// A sandboxed preload cannot use ES modules nor load other files: it is one
// CommonJS file that imports only `electron`. Shared code is used for types.
import electron = require("electron");
import type * as Shared from "@mane/shared" with {
  "resolution-mode": "import",
};

// The compiler fails if these names differ from the ones in @mane/shared.
const channels: typeof Shared.IPC = {
  getAgentStatus: "agent:get-status",
  restartAgent: "agent:restart",
  agentStatus: "agent:status",
};

const { contextBridge, ipcRenderer } = electron;

const api: Shared.PreloadApi = {
  getAgentStatus: () => ipcRenderer.invoke(channels.getAgentStatus),
  restartAgent: () => ipcRenderer.invoke(channels.restartAgent),
  onAgentStatus: (listener) => {
    const forward = (_event: unknown, status: unknown): void => {
      listener(status);
    };
    ipcRenderer.on(channels.agentStatus, forward);
    return () => {
      ipcRenderer.removeListener(channels.agentStatus, forward);
    };
  },
};

contextBridge.exposeInMainWorld("agentApi", api);
