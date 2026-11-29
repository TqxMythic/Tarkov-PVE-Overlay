// Bridge for the Settings window only.
import { contextBridge, ipcRenderer } from "electron";
import type { SettingsBridge } from "../shared/types";

const api: SettingsBridge = {
  get: () => ipcRenderer.invoke("settings-ui:get"),
  defaults: () => ipcRenderer.invoke("settings-ui:defaults"),
  save: (patch) => ipcRenderer.invoke("settings-ui:save", patch),
  displays: () => ipcRenderer.invoke("settings-ui:displays"),
  pauseHotkeys: (paused) => ipcRenderer.send("settings-ui:pause-hotkeys", paused),
  openFolder: (which) => ipcRenderer.send("settings-ui:open-folder", which),
  isPackaged: () => ipcRenderer.invoke("settings-ui:is-packaged"),
  hideout: () => ipcRenderer.invoke("settings-ui:hideout"),
  setHideoutLevel: (id, level) => ipcRenderer.invoke("settings-ui:hideout-set", id, level),
  version: () => ipcRenderer.invoke("settings-ui:version"),
  checkUpdates: () => ipcRenderer.invoke("settings-ui:check-updates"),
};

contextBridge.exposeInMainWorld("settingsApi", api);
