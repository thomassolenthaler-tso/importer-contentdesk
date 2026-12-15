import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi, Progress } from "../shared/contracts.ts";

const api: DesktopApi = {
  open: () => ipcRenderer.invoke("cleaner:open"),
  reanalyze: (overrides) => ipcRenderer.invoke("cleaner:reanalyze", overrides),
  prepare: (selections) => ipcRenderer.invoke("cleaner:prepare", selections),
  save: () => ipcRenderer.invoke("cleaner:save"),
  cancel: () => ipcRenderer.invoke("cleaner:cancel"),
  onProgress(callback) {
    const listener = (_event: Electron.IpcRendererEvent, progress: Progress): void => callback(progress);
    ipcRenderer.on("cleaner:progress", listener);
    return () => ipcRenderer.removeListener("cleaner:progress", listener);
  },
};

contextBridge.exposeInMainWorld("cleaner", api);
