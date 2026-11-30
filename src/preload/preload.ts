// Exposes a small, typed API to the renderer. The renderer gets no Node or Electron access.
import { contextBridge, ipcRenderer } from "electron";
import type { OverlayBridge } from "../shared/types";

const bridge: OverlayBridge = {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  searchPrices: (query) => ipcRenderer.invoke("prices:search", query),
  closePriceCheck: () => ipcRenderer.send("price-check:close"),
  onTogglePanels: (cb) => ipcRenderer.on("overlay:toggle-panels", (_e, visible: boolean) => cb(visible)),
  onPriceCheck: (cb) => ipcRenderer.on("overlay:price-check", (_e, open: boolean) => cb(open)),
  getRaidState: () => ipcRenderer.invoke("raid:get"),
  onRaidState: (cb) => ipcRenderer.on("raid:state", (_e, state) => cb(state)),
  getPlayerFix: () => ipcRenderer.invoke("player:get"),
  onPlayerFix: (cb) => ipcRenderer.on("player:fix", (_e, fix) => cb(fix)),
  onMinimapMode: (cb) => ipcRenderer.on("minimap:mode", (_e, mode) => cb(mode)),
  onMapZoom: (cb) => ipcRenderer.on("map:zoom", () => cb()),
  mapHover: (on) => ipcRenderer.send("map:hover", !!on),
  getMapAssets: (key) => ipcRenderer.invoke("map:assets", key),
  onSettings: (cb) => ipcRenderer.on("settings:changed", (_e, s) => cb(s)),
  getBetween: () => ipcRenderer.invoke("between:get"),
  onBetweenVisible: (cb) => ipcRenderer.on("between:visible", (_e, v: boolean) => cb(v)),
  onBetweenChanged: (cb) => ipcRenderer.on("between:changed", () => cb()),
  getQuests: () => ipcRenderer.invoke("quests:get"),
  setTracked: (id, on) => ipcRenderer.invoke("quests:track", id, on),
  setFavorite: (id, on) => ipcRenderer.invoke("quests:favorite", id, on),
  setStepDone: (id, on) => ipcRenderer.invoke("quests:step", id, on),
  closeQuestPicker: () => ipcRenderer.send("quest-picker:close"),
  getAmmoChart: () => ipcRenderer.invoke("ammo:get"),
  closeAmmoChart: () => ipcRenderer.send("ammo:close"),
  onAmmoChart: (cb) => ipcRenderer.on("ammo:open", (_e, open: boolean) => cb(open)),
  openSettings: () => ipcRenderer.send("overlay:open-settings"),
  onQuestPicker: (cb) => ipcRenderer.on("quests:picker", (_e, open: boolean) => cb(open)),
  onQuestsChanged: (cb) => ipcRenderer.on("quests:changed", () => cb()),
  onNotify: (cb) => ipcRenderer.on("overlay:notify", (_e, n) => cb(n)),
  getScavReady: () => ipcRenderer.invoke("scav:get"),
  onScavReady: (cb) => ipcRenderer.on("scav:ready", (_e, at) => cb(typeof at === "number" ? at : null)),
};

contextBridge.exposeInMainWorld("overlay", bridge);
