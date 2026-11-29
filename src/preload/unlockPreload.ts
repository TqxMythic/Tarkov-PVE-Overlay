// Bridge for the access code window only.
import { contextBridge, ipcRenderer } from "electron";
import type { UnlockBridge } from "../shared/types";

const api: UnlockBridge = {
  submit: (code) => ipcRenderer.invoke("unlock:submit", code),
  quit: () => ipcRenderer.send("unlock:quit"),
};
contextBridge.exposeInMainWorld("unlockApi", api);
