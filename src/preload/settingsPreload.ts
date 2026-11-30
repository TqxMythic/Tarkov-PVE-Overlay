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
  feedbackPickShot: () => ipcRenderer.invoke("settings-ui:feedback-pick"),
  feedbackPasteShot: () => ipcRenderer.invoke("settings-ui:feedback-paste"),
  feedbackClearShot: () => ipcRenderer.send("settings-ui:feedback-clear"),
  feedbackSend: (input) => ipcRenderer.invoke("settings-ui:feedback-send", input),
  onOpenFeedback: (cb) => {
    ipcRenderer.on("settings-ui:open-feedback", () => cb());
  },
  testSound: () => ipcRenderer.send("settings-ui:test-sound"),
  newSquadCode: () => ipcRenderer.invoke("settings-ui:squad-new"),
  squadStatus: () => ipcRenderer.invoke("settings-ui:squad-status"),
  tarkovTrackerImport: (mode) => ipcRenderer.invoke("settings-ui:tt-import", mode),
  openLink: (url) => ipcRenderer.send("settings-ui:open-link", url),
};

contextBridge.exposeInMainWorld("settingsApi", api);
