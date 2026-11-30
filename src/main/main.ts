// Main process: one transparent, always-on-top, click-through window over the game.
//
// ToS line (see README): this app never reads or writes game memory, never injects into the game,
// never reads the screen. It is an ordinary window that sits on top of the game, like Discord's
// or Overwolf's overlays, and its data comes from public web APIs.
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, screen, shell, Tray } from "electron";
import { join } from "node:path";
import { DEFAULT_SETTINGS, firstRun, loadSettings, normalize, settingsPath, writeSettings } from "./settings";
import { buildAmmoChart, searchPrices } from "./tarkovApi";
import { LogWatcher } from "./logWatcher";
import { ScreenshotWatcher } from "./screenshotWatcher";
import { getMapAssets } from "./mapAssets";
import { Progress } from "./progress";
import { buildBetween } from "./between";
import { buildQuests } from "./quests";
import { getGame, getHideout, getTasks } from "./tarkovData";
import { newSquadCode, Squad } from "./squad";
import { ProgressBackup } from "./progressBackup";
import { SUPABASE_KEY, SUPABASE_URL } from "./dbConfig";
import { machineId } from "./access";
import { checkNow, handleUpdatePrompt, openDownload, restartToUpdate, startUpdates, updateState } from "./updater";
import { TapOrHold, acceleratorToVk, keyStateReader } from "./holdKey";
import { checkIn, isUnlocked, loadCodeHashes, tryUnlock } from "./access";
import { captureConsole, diagnostics } from "./diag";
import { readShot, sendFeedback } from "./feedback";

captureConsole();
import type { DisplayInfo, GameMode, HideoutLevels, Hotkeys, LogEvent, MinimapMode, PlayerFix, RaidState, SaveResult, Settings } from "../shared/types";

const DEMO = process.argv.includes("--demo");

let win: BrowserWindow | null = null;
let settingsWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let settings: Settings;
let panelsVisible = true;
let priceOpen = false;
let logWatcher: LogWatcher | null = null;
let shotWatcher: ScreenshotWatcher | null = null;
let lastFix: PlayerFix | null = null;
/** Off by default: some players find a map too much. */
let minimapMode: MinimapMode = "off";
let progress: Progress;
let betweenVisible = false;
let betweenTimer: NodeJS.Timeout | null = null;
let questsOpen = false;
let ammoOpen = false;
let squad: Squad | null = null;
let backup: ProgressBackup | null = null;
/** Quests started before this (old logs read at startup) are never auto-tracked. */
const startedAt = Date.now();

if (!app.requestSingleInstanceLock()) app.quit();

function overlayBounds() {
  const displays = screen.getAllDisplays();
  return (displays[settings.display] ?? screen.getPrimaryDisplay()).bounds;
}

function createWindow(): BrowserWindow {
  const { x, y, width, height } = overlayBounds();

  const w = new BrowserWindow({
    x, y, width, height,
    transparent: true,
    backgroundColor: "#00000000",
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, "../preload/preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // The alert chimes play without a click on the overlay.
      autoplayPolicy: "no-user-gesture-required",
    },
  });

  // "screen-saver" is the highest always-on-top level, so it stays above a borderless-windowed game.
  w.setAlwaysOnTop(true, "screen-saver");
  setClickThrough(w, true);
  w.loadFile(join(__dirname, "../renderer/index.html"));
  // showInactive: appear without taking keyboard focus away from the game.
  w.once("ready-to-show", () => w.showInactive());
  w.webContents.on("did-finish-load", () => w.webContents.send("minimap:mode", minimapMode));
  // Never let links open inside the overlay.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  return w;
}

/** Click-through: mouse events pass straight to the game underneath. */
function setClickThrough(w: BrowserWindow, on: boolean) {
  w.setIgnoreMouseEvents(on, { forward: true });
  w.setFocusable(!on);
}

function togglePanels() {
  if (!win) return;
  if (panelsVisible && priceOpen) setPriceOpen(false);
  if (panelsVisible && questsOpen) setQuestPickerOpen(false);
  if (panelsVisible && ammoOpen) setAmmoOpen(false);
  setPanelsVisible(!panelsVisible);
}

/**
 * Shows or hides the panels. With every panel hidden the overlay window itself is hidden too, so
 * there's no full-screen see-through window sitting on top of the game: Windows can then give
 * Tarkov its fastest way to the screen, and the hidden page's timers slow down.
 */
function setPanelsVisible(visible: boolean) {
  if (!win) return;
  panelsVisible = visible;
  win.webContents.send("overlay:toggle-panels", visible);
  if (!visible) win.hide();
  else if (!win.isVisible()) {
    win.showInactive();
    // Windows can drop the window's top-most level while it's hidden.
    win.setAlwaysOnTop(true, "screen-saver");
  }
}

function setPriceOpen(open: boolean) {
  if (!win) return;
  if (open && questsOpen) setQuestPickerOpen(false);
  if (open && ammoOpen) setAmmoOpen(false);
  priceOpen = open;
  if (open && !panelsVisible) {
    setPanelsVisible(true);
  }
  // While the price check is open the overlay takes keyboard and mouse input; Esc gives it back.
  setClickThrough(win, !open);
  if (open) win.focus();
  else win.blur();
  win.webContents.send("overlay:price-check", open);
}

/** The quest picker takes keyboard and mouse input like the price check; Esc gives it back. */
function setQuestPickerOpen(open: boolean) {
  if (!win) return;
  if (open && priceOpen) setPriceOpen(false);
  if (open && ammoOpen) setAmmoOpen(false);
  questsOpen = open;
  if (open && !panelsVisible) {
    setPanelsVisible(true);
  }
  setClickThrough(win, !open);
  if (open) win.focus();
  else win.blur();
  win.webContents.send("quests:picker", open);
}

/** The ammo chart takes keyboard and mouse input like the quest picker; Esc gives it back. */
function setAmmoOpen(open: boolean) {
  if (!win) return;
  if (open && priceOpen) setPriceOpen(false);
  if (open && questsOpen) setQuestPickerOpen(false);
  ammoOpen = open;
  if (open && !panelsVisible) {
    setPanelsVisible(true);
  }
  setClickThrough(win, !open);
  if (open) win.focus();
  else win.blur();
  win.webContents.send("ammo:open", open);
}

let questsTimer: NodeJS.Timeout | null = null;
/** Tracking or ticks changed: refresh the tracker, picker and between panels (batched). */
function questsChanged() {
  betweenChanged();
  squad?.changed();
  backup?.changed();
  if (questsTimer) return;
  questsTimer = setTimeout(() => {
    questsTimer = null;
    win?.webContents.send("quests:changed");
  }, 200);
}

function setBetweenVisible(visible: boolean) {
  if (!win) return;
  betweenVisible = visible;
  if (visible && !panelsVisible) {
    setPanelsVisible(true);
  }
  win.webContents.send("between:visible", visible);
}

/** New quest/flea events: tell the panels to refresh (batched). */
function betweenChanged() {
  if (betweenTimer) return;
  betweenTimer = setTimeout(() => {
    betweenTimer = null;
    win?.webContents.send("between:changed");
  }, 500);
}

// While the mouse is over the full map (only possible when the game shows a cursor), take mouse
// input so the wheel zooms and dragging pans; give it back to the game when the mouse leaves.
ipcMain.on("map:hover", (e, on: unknown) => {
  if (!win || e.sender !== win.webContents || priceOpen || questsOpen || ammoOpen) return;
  win.setIgnoreMouseEvents(!on, { forward: true });
});

function cycleMinimap() {
  const order: MinimapMode[] = ["off", "mini", "full"];
  setMinimapMode(order[(order.indexOf(minimapMode) + 1) % order.length]);
}

function setMinimapMode(mode: MinimapMode) {
  if (!win) return;
  minimapMode = mode;
  if (minimapMode !== "off" && !panelsVisible) {
    setPanelsVisible(true);
  }
  win.webContents.send("minimap:mode", minimapMode);
}

/** Watches the Screenshots folder; each new screenshot's filename gives your position. */
function startScreenshotWatcher() {
  shotWatcher?.stop();
  const folder = settings.screenshots.folder ?? join(app.getPath("documents"), "Escape From Tarkov", "Screenshots");
  shotWatcher = new ScreenshotWatcher(folder, (file) => {
    if (!settings.screenshots.recycleAfterRead) return;
    // Give the game a moment to finish writing, then move it to the Recycle Bin (recoverable).
    setTimeout(() => shell.trashItem(file).catch((err) => console.warn("Could not recycle", file, err)), 4000);
  });
  shotWatcher.on("fix", (f: { x: number; y: number; z: number; yaw: number; at: number }) => {
    lastFix = { x: f.x, y: f.y, z: f.z, yaw: f.yaw, at: f.at, mapKey: logWatcher?.state.mapKey ?? null };
    win?.webContents.send("player:fix", lastFix);
  });
  shotWatcher.start();
}

let mapHold: { vk: number; ctl: TapOrHold } | null = null;
let peekReturnTo: MinimapMode = "off";

/** Map key: a tap cycles off → mini → full; holding it shows the full map until you let go (Windows). */
function onMapKey() {
  const vk = acceleratorToVk(settings.hotkeys.minimap);
  const read = settings.minimap.holdToPeek && vk != null ? keyStateReader() : null;
  if (!read || vk == null) return cycleMinimap();
  if (mapHold?.vk !== vk) {
    mapHold?.ctl.stop();
    mapHold = {
      vk,
      ctl: new TapOrHold(() => read(vk), {
        tap: cycleMinimap,
        holdStart: () => {
          peekReturnTo = minimapMode === "full" ? "off" : minimapMode;
          setMinimapMode("full");
        },
        holdEnd: () => setMinimapMode(peekReturnTo),
      }),
    };
  }
  mapHold.ctl.press();
}

const HOTKEY_NAMES: Record<keyof Hotkeys, string> = {
  togglePanels: "Hide / show panels",
  priceCheck: "Price check",
  minimap: "Map",
  between: "Between-raid panels",
  quests: "Quest picker",
  settings: "Settings",
  ammo: "Ammo chart",
  mapZoom: "Zoom full map",
};

/**
 * Registers the global hotkeys. A key that can't be registered (taken by another app, or not a
 * valid key name) falls back to `fallback`'s key for that action. Returns what went wrong.
 */
function registerHotkeys(fallback?: Hotkeys): string[] {
  globalShortcut.unregisterAll();
  const errors: string[] = [];
  const actions: Record<keyof Hotkeys, () => void> = {
    togglePanels,
    priceCheck: () => setPriceOpen(!priceOpen),
    minimap: onMapKey,
    between: () => setBetweenVisible(!betweenVisible),
    quests: () => setQuestPickerOpen(!questsOpen),
    settings: toggleSettingsWindow,
    ammo: () => setAmmoOpen(!ammoOpen),
    mapZoom: () => {
      if (minimapMode !== "full") setMinimapMode("full");
      else win?.webContents.send("map:zoom");
    },
  };
  const used = new Set<string>();
  for (const k of Object.keys(actions) as (keyof Hotkeys)[]) {
    const tryKey = (accel: string) => {
      if (used.has(accel.toLowerCase())) return false;
      try {
        return globalShortcut.register(accel, actions[k]);
      } catch {
        return false;
      }
    };
    const accel = settings.hotkeys[k];
    if (tryKey(accel)) {
      used.add(accel.toLowerCase());
      continue;
    }
    const why = used.has(accel.toLowerCase()) ? "is already used by another overlay action" : "is in use by another app or isn't a valid key";
    errors.push(`${HOTKEY_NAMES[k]}: ${accel} ${why}.`);
    const prev = fallback?.[k] ?? DEFAULT_SETTINGS.hotkeys[k];
    if (prev !== accel && tryKey(prev)) {
      used.add(prev.toLowerCase());
      settings.hotkeys[k] = prev;
      errors[errors.length - 1] += ` Kept ${prev}.`;
    }
  }
  errors.forEach((e) => console.warn("Hotkey:", e));
  return errors;
}

/** Watches the game's log files for the map, PVE/PVP and raid start/end. */
function startLogWatcher() {
  logWatcher?.stop();
  const lw = new LogWatcher(settings.eftLogsPath);
  logWatcher = lw;
  let prevPhase: RaidState["phase"] | null = null;
  lw.on("state", (s: RaidState) => {
    win?.webContents.send("raid:state", s);
    // A scav raid started (live, not the startup catch-up): your scav is on cooldown from now.
    if (prevPhase && prevPhase !== "in-raid" && s.phase === "in-raid" && s.raidType === "scav" && s.startedAt) void startScavCooldown(s.startedAt);
    // Open the between-raid panels when a raid ends, close them when the next one loads.
    // (prevPhase is null on the startup catch-up, which shouldn't pop anything open.)
    if (prevPhase && s.phase !== prevPhase) {
      if (s.phase === "ended" && settings.show.betweenAuto) setBetweenVisible(true);
      if (["loading", "matching", "starting", "in-raid"].includes(s.phase) && betweenVisible) setBetweenVisible(false);
    }
    // Out of a raid again: a good moment to offer a downloaded update ("Later" waits for this).
    if (prevPhase && s.phase !== prevPhase && (s.phase === "ended" || s.phase === "idle")) {
      if (updateState().status !== "none") updatePromptDue = true;
      setTimeout(maybePromptUpdate, 4000);
    }
    prevPhase = s.phase;
    betweenChanged();
  });
  lw.on("events", (events: LogEvent[]) => {
    if (progress.apply(events, { autoTrack: settings.tracker.autoTrack, autoTrackAfter: startedAt })) questsChanged();
    // Only what happens while the overlay runs, not old logs read at startup.
    for (const e of events) {
      if (e.kind !== "quest" || e.at <= startedAt || e.mode === "unknown" || e.status === "started") continue;
      if (e.status === "failed" && settings.alerts.failedQuest) void notifyFailed(e.mode, e.taskId);
    }
  });
  void lw.start().then(async () => {
    const done = await lw.backfill(progress.backfilled);
    progress.markBackfilled(done);
  });
}

/** Your scav's cooldown: Settings → Alerts minutes, else the game's base cooldown. */
async function startScavCooldown(raidStart: number) {
  const mode = currentGameMode();
  const base = settings.alerts.scavCooldownMin > 0 ? settings.alerts.scavCooldownMin * 60 : ((await getGame(mode)).value?.scavCooldownSeconds ?? 1500);
  const at = raidStart + base * 1000;
  if (progress.setScavReadyAt(mode, at)) {
    backup?.changed();
    win?.webContents.send("scav:ready", at);
    betweenChanged();
  }
}

async function notifyFailed(mode: GameMode, taskId: string) {
  const name = (await getTasks(mode)).value?.find((t) => t.id === taskId)?.name ?? "A quest";
  win?.webContents.send("overlay:notify", { kind: "quest-failed", text: `${name} failed. Restart it at the trader.` });
}

/** Price lookups follow the mode the game reports in its logs, falling back to settings. */
function currentGameMode(): GameMode {
  const mode = logWatcher?.state.sessionMode;
  return mode === "pve" || mode === "regular" ? mode : settings.gameMode;
}

function createTray() {
  const icon = nativeImage.createFromPath(join(__dirname, "../../assets/tray.png"));
  tray = new Tray(icon);
  tray.setToolTip("Tarkov PVE Overlay");
  refreshTrayMenu();
}

function refreshTrayMenu() {
  if (!tray) return;
  const up = updateState();
  const update: Electron.MenuItemConstructorOptions[] =
    up.status === "ready"
      ? [{ label: `Restart to update to ${up.version}`, click: restartToUpdate }, { type: "separator" }]
      : up.status === "available"
        ? [{ label: `Download update ${up.version}…`, click: openDownload }, { type: "separator" }]
        : [];
  tray.setToolTip(up.status === "none" ? "Tarkov PVE Overlay" : `Tarkov PVE Overlay (update ${up.version} available)`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...update,
      { label: `Show / hide panels (${settings.hotkeys.togglePanels})`, click: togglePanels },
      { label: `Price check (${settings.hotkeys.priceCheck})`, click: () => setPriceOpen(true) },
      { label: `Map: off / mini / full (${settings.hotkeys.minimap})`, click: cycleMinimap },
      { label: `Between-raid panels (${settings.hotkeys.between})`, click: () => setBetweenVisible(!betweenVisible) },
      { label: `Quest picker (${settings.hotkeys.quests})`, click: () => setQuestPickerOpen(true) },
      { label: `Ammo chart (${settings.hotkeys.ammo})`, click: () => setAmmoOpen(true) },
      { type: "separator" },
      { label: `Settings… (${settings.hotkeys.settings})`, click: openSettingsWindow },
      { label: "Send feedback…", click: openFeedback },
      { label: "Reload settings file", click: reloadSettings },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
}

function reloadSettings() {
  applySettings(loadSettings());
}

/**
 * Start with Windows. Only for the built app: from source it would register electron.exe. The portable
 * .exe unpacks to a temp folder each run, so register the .exe you launched, not the unpacked copy.
 */
function applyLoginItem() {
  if (!app.isPackaged || process.platform !== "win32") return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  try {
    app.setLoginItemSettings({ openAtLogin: settings.startWithWindows, path: exe });
  } catch (err) {
    console.warn("Could not change start-with-Windows:", err);
  }
}

/** Saves new settings and applies them to the running overlay without a restart. */
function applySettings(next: Settings): SaveResult {
  const prev = settings;
  settings = next;
  let errors: string[] = [];
  if (JSON.stringify(prev.hotkeys) !== JSON.stringify(next.hotkeys)) errors = registerHotkeys(prev.hotkeys);
  if (prev.eftLogsPath !== next.eftLogsPath) startLogWatcher();
  if (prev.screenshots.folder !== next.screenshots.folder) startScreenshotWatcher();
  if (prev.display !== next.display && win) win.setBounds(overlayBounds());
  if (prev.startWithWindows !== next.startWithWindows) applyLoginItem();
  if (prev.backup.code !== next.backup.code || prev.backup.enabled !== next.backup.enabled) backup?.start();
  if (prev.squad.code !== next.squad.code || prev.squad.name !== next.squad.name) {
    if (prev.squad.code && !next.squad.code) void squad?.leave();
    if (next.squad.code) squad?.start();
    else squad?.stop();
  }
  writeSettings(settings);
  tray?.destroy();
  createTray();
  win?.webContents.send("settings:changed", settings);
  return { ok: errors.length === 0, settings, errors };
}

/** A normal window with every option, styled like the overlay. Changes apply live. */
/** The Settings hotkey: opens Settings, or closes it if it's already in front. */
function toggleSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed() && settingsWin.isVisible() && settingsWin.isFocused()) settingsWin.close();
  else openSettingsWindow();
}

function openSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 600,
    height: 780,
    minWidth: 420,
    minHeight: 500,
    title: "Tarkov PVE Overlay · Settings",
    backgroundColor: "#0c0d0c",
    autoHideMenuBar: true,
    icon: join(__dirname, "../../assets/tray.png"),
    webPreferences: {
      preload: join(__dirname, "../preload/settingsPreload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  settingsWin.loadFile(join(__dirname, "../settings/settings.html"));
  settingsWin.webContents.setWindowOpenHandler(({ url }) => {
    if (allowedLink(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  // If a hotkey recording is interrupted, make sure hotkeys come back.
  settingsWin.on("blur", () => registerHotkeys());
  settingsWin.on("closed", () => {
    settingsWin = null;
    registerHotkeys();
  });
}

const fromSettingsWin = (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) =>
  !!settingsWin && !settingsWin.isDestroyed() && e.sender === settingsWin.webContents;

ipcMain.handle("settings-ui:get", () => settings);
ipcMain.handle("settings-ui:defaults", () => DEFAULT_SETTINGS);
ipcMain.handle("settings-ui:save", (e, patch: unknown) => {
  if (!fromSettingsWin(e)) return { ok: false, settings, errors: ["Not allowed."] };
  // Deep-merge the patch over the current settings, then validate everything.
  const merged = deepMerge(structuredClone(settings), patch);
  return applySettings(normalize(merged, settings));
});
ipcMain.handle("settings-ui:displays", (): DisplayInfo[] => {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, index) => ({
    index,
    label: `Display ${index + 1} · ${d.size.width}×${d.size.height}${d.id === primary ? " (main)" : ""}`,
  }));
});
ipcMain.on("settings-ui:pause-hotkeys", (e, paused: unknown) => {
  if (!fromSettingsWin(e)) return;
  if (paused === true) globalShortcut.unregisterAll();
  else registerHotkeys();
});
ipcMain.on("settings-ui:open-folder", (e, which: unknown) => {
  if (!fromSettingsWin(e)) return;
  if (which === "settings") shell.showItemInFolder(settingsPath());
  if (which === "screenshots") shell.openPath(shotWatcher?.folder ?? "");
  if (which === "logs" && logWatcher?.state.logsPath) shell.openPath(logWatcher.state.logsPath);
});

/** Credits and help links the Settings window may open in the browser. */
const LINK_HOSTS = ["tarkov.dev", "creativecommons.org", "github.com"];
function allowedLink(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 300) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && LINK_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}
ipcMain.on("settings-ui:open-link", (e, url: unknown) => {
  if (fromSettingsWin(e) && allowedLink(url)) void shell.openExternal(url);
});
ipcMain.on("settings-ui:test-sound", (e) => {
  if (fromSettingsWin(e)) win?.webContents.send("overlay:notify", { kind: "test-sound", text: "" });
});
ipcMain.handle("settings-ui:squad-new", (e) => (fromSettingsWin(e) ? newSquadCode() : ""));
ipcMain.handle("settings-ui:backup-status", (e) => (fromSettingsWin(e) && backup ? backup.sync() : { ok: false, message: "Not allowed." }));
ipcMain.handle("settings-ui:squad-status", (e) => (fromSettingsWin(e) && squad ? squad.sync() : null));

// ---- "Update ready" pop-up ---------------------------------------------------------------------
// Never over a raid: only while the game is in its menus (or not running). "Later" asks again the
// next time a raid ends.
const BUSY_PHASES = ["loading", "matching", "starting", "in-raid"];
let updatePromptDue = false;
let updatePromptOpen = false;

async function maybePromptUpdate() {
  const up = updateState();
  if (!updatePromptDue || updatePromptOpen || up.status === "none") return;
  if (BUSY_PHASES.includes(logWatcher?.state.phase ?? "idle")) return;
  updatePromptDue = false;
  updatePromptOpen = true;
  const ready = up.status === "ready";
  try {
    const r = await dialog.showMessageBox({
      type: "info",
      title: "Tarkov PVE Overlay",
      message: ready ? `Version ${up.version} is ready to install` : `Version ${up.version} is out`,
      detail: ready
        ? "Restarting the overlay takes a few seconds. Later: it installs when the overlay closes, and you'll be asked again after your next raid."
        : "This portable version can't update itself. Download the new one, or be asked again after your next raid.",
      buttons: [ready ? "Restart now" : "Download", "Later"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (r.response === 0) (ready ? restartToUpdate : openDownload)();
  } finally {
    updatePromptOpen = false;
  }
}

// ---- Send feedback (form lives in the Settings window) -----------------------------------------
let feedbackShot: { name: string; type: string; data: string } | null = null;

function openFeedback() {
  const ready = !!settingsWin && !settingsWin.isDestroyed();
  openSettingsWindow();
  const send = () => settingsWin?.webContents.send("settings-ui:open-feedback");
  if (ready && !settingsWin!.webContents.isLoading()) send();
  else settingsWin?.webContents.once("did-finish-load", send);
}

ipcMain.handle("settings-ui:feedback-pick", async (e) => {
  if (!fromSettingsWin(e) || !settingsWin) return null;
  const r = await dialog.showOpenDialog(settingsWin, {
    title: "Attach a screenshot",
    defaultPath: join(app.getPath("pictures"), "Screenshots"),
    filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg"] }],
    properties: ["openFile"],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const shot = await readShot(r.filePaths[0]);
  if (typeof shot === "string") return { error: shot };
  const name = r.filePaths[0].split(/[\\/]/).pop() ?? "screenshot";
  feedbackShot = { name, ...shot };
  return { name };
});

ipcMain.handle("settings-ui:feedback-paste", async (e) => {
  if (!fromSettingsWin(e)) return { error: "Not allowed." };
  const items = await clipboard.read().catch(() => []);
  const item = items.find((i) => i.types.includes("image/png"));
  const blob = item ? await item.getType("image/png").catch(() => null) : null;
  if (!(blob instanceof Blob) || !blob.size) return { error: "No picture on the clipboard. Press Win+Shift+S, snip, then try again." };
  const png = Buffer.from(await blob.arrayBuffer());
  if (png.length > 7_000_000) return { error: "That picture is too big (7 MB at most)." };
  feedbackShot = { name: "Pasted screenshot", type: "image/png", data: png.toString("base64") };
  return { name: feedbackShot.name };
});

ipcMain.on("settings-ui:feedback-clear", (e) => {
  if (fromSettingsWin(e)) feedbackShot = null;
});

ipcMain.handle("settings-ui:feedback-send", async (e, input: unknown) => {
  if (!fromSettingsWin(e) || !input || typeof input !== "object") return { ok: false, error: "Not allowed." };
  const i = input as Record<string, unknown>;
  const form = {
    type: String(i.type) as "bug" | "idea" | "data",
    message: String(i.message ?? ""),
    name: String(i.name ?? ""),
    about: typeof i.about === "string" ? i.about.slice(0, 120) : "",
    diagnostics: i.diagnostics === true,
  };
  const diag = form.diagnostics ? diagnostics({ settings, raid: logWatcher?.state ?? null, update: updateState() }) : null;
  const res = await sendFeedback(form, feedbackShot ? { type: feedbackShot.type, data: feedbackShot.data } : null, diag);
  if (res.ok) feedbackShot = null;
  return res;
});

ipcMain.handle("settings-ui:is-packaged", () => app.isPackaged);
ipcMain.handle("settings-ui:version", () => app.getVersion());
ipcMain.handle("settings-ui:check-updates", (e) => (fromSettingsWin(e) ? checkNow() : null));
ipcMain.handle("settings-ui:hideout", async (e): Promise<HideoutLevels> => {
  const mode = currentGameMode();
  if (!fromSettingsWin(e)) return { mode, stations: [], error: "Not allowed." };
  const res = await getHideout(mode);
  const levels = progress.mode(mode).hideout;
  const stations = (res.value ?? [])
    .filter((st) => st.levels.length)
    .map((st) => ({ id: st.id, name: st.name, maxLevel: Math.max(...st.levels.map((l) => l.level)), level: levels[st.id] ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { mode, stations, error: res.error };
});
ipcMain.handle("settings-ui:hideout-set", (e, id: unknown, level: unknown) => {
  if (!fromSettingsWin(e) || typeof id !== "string" || !id || id.length > 100) return;
  const n = typeof level === "number" && Number.isFinite(level) ? Math.min(10, Math.max(0, Math.round(level))) : 0;
  if (progress.setHideoutLevel(currentGameMode(), id, n)) {
    betweenChanged();
    squad?.changed();
    backup?.changed();
  }
});

function deepMerge(target: any, patch: unknown): any {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return target;
  for (const [k, v] of Object.entries(patch)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    if (v && typeof v === "object" && !Array.isArray(v) && target[k] && typeof target[k] === "object") deepMerge(target[k], v);
    else target[k] = v;
  }
  return target;
}

ipcMain.handle("settings:get", () => settings);
ipcMain.handle("prices:search", (_e, query: unknown) => {
  const mode = currentGameMode();
  const p = progress.mode(mode);
  const ctx = {
    tracked: p.tracked,
    quests: Object.fromEntries(Object.entries(p.quests).map(([id, q]) => [id, q.status])),
    doneSteps: p.done,
    hideout: p.hideout,
  };
  const mates = (squad?.current()?.members ?? []).map((m) => ({ name: m.name, needs: m.needs }));
  return searchPrices(typeof query === "string" ? query.slice(0, 80) : "", mode, DEMO, ctx, mates);
});
ipcMain.handle("raid:get", () => logWatcher?.state ?? null);
ipcMain.handle("player:get", () => lastFix);
ipcMain.handle("map:assets", (_e, key: unknown) => (typeof key === "string" ? getMapAssets(key, currentGameMode()) : null));
ipcMain.on("price-check:close", () => setPriceOpen(false));
ipcMain.handle("between:get", () => buildBetween(currentGameMode(), progress, logWatcher?.state ?? null, squad?.current() ?? null));
ipcMain.handle("scav:get", () => {
  const at = progress.mode(currentGameMode()).scavReadyAt;
  return at && at > Date.now() ? at : null;
});
ipcMain.handle("quests:get", () => buildQuests(currentGameMode(), progress));
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 200;
ipcMain.handle("quests:track", (_e, id: unknown, on: unknown) => {
  if (isId(id) && progress.setTracked(currentGameMode(), id, on === true)) questsChanged();
});
ipcMain.handle("quests:favorite", (_e, id: unknown, on: unknown) => {
  if (isId(id) && progress.setFavorite(currentGameMode(), id, on === true)) questsChanged();
});
ipcMain.handle("quests:step", (_e, id: unknown, on: unknown) => {
  if (isId(id) && progress.setStepDone(currentGameMode(), id, on === true)) {
    questsChanged();
  }
});
ipcMain.on("quest-picker:close", () => setQuestPickerOpen(false));
ipcMain.on("ammo:close", () => setAmmoOpen(false));
ipcMain.handle("ammo:get", () => buildAmmoChart(currentGameMode(), DEMO));
ipcMain.on("overlay:open-settings", (e) => {
  if (e.sender !== win?.webContents) return;
  setQuestPickerOpen(false);
  openSettingsWindow();
});

let unlockWin: BrowserWindow | null = null;
let started = false;
let failedTries = 0;
let lockedUntil = 0;

/** Asks for the access code; the overlay starts once a valid one is entered. Closing it quits. */
function openUnlockWindow(hashes: string[]) {
  unlockWin = new BrowserWindow({
    width: 440,
    height: 330,
    resizable: false,
    title: "Tarkov PVE Overlay",
    backgroundColor: "#0c0d0c",
    autoHideMenuBar: true,
    icon: join(__dirname, "../../assets/tray.png"),
    webPreferences: { preload: join(__dirname, "../preload/unlockPreload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  unlockWin.loadFile(join(__dirname, "../unlock/unlock.html"));
  unlockWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  unlockWin.on("closed", () => {
    unlockWin = null;
    if (!started) app.quit();
  });
  ipcMain.handle("unlock:submit", async (e, code: unknown) => {
    if (e.sender !== unlockWin?.webContents) return { ok: false, error: "Not allowed." };
    if (Date.now() < lockedUntil) return { ok: false, error: `Too many tries. Wait ${Math.ceil((lockedUntil - Date.now()) / 1000)} s.` };
    const error = typeof code === "string" ? await tryUnlock(code.slice(0, 100), hashes) : "That key didn't work.";
    if (!error) {
      startApp();
      unlockWin?.close();
      return { ok: true };
    }
    if (++failedTries % 5 === 0) lockedUntil = Date.now() + 30_000;
    return { ok: false, error };
  });
  ipcMain.on("unlock:quit", () => app.quit());
}

app.whenReady().then(() => {
  // The access key is only asked for in the built .exe (or with --require-code when testing).
  const hashes = loadCodeHashes();
  const gate = (app.isPackaged || process.argv.includes("--require-code")) && !DEMO;
  if (gate && !isUnlocked()) openUnlockWindow(hashes);
  else {
    startApp();
    if (gate) void checkIn();
  }
});

function startApp() {
  if (started) return;
  started = true;
  settings = loadSettings();
  progress = new Progress();
  minimapMode = settings.minimap.startMode;
  squad = new Squad({
    code: () => settings.squad.code,
    name: () => settings.squad.name,
    mode: currentGameMode,
    progress: () => progress,
    onChange: betweenChanged,
  });
  if (settings.squad.code && !DEMO) squad.start();
  // Your progress backup: a private code made once, then backed up by itself every few minutes.
  if (!settings.backup.code) {
    settings = { ...settings, backup: { ...settings.backup, code: newSquadCode() } };
    writeSettings(settings);
  }
  backup = new ProgressBackup({
    code: () => settings.backup.code,
    enabled: () => settings.backup.enabled && !DEMO,
    progress: () => progress,
    machine: machineId,
    url: SUPABASE_URL,
    key: SUPABASE_KEY,
    fetch: (url, init) => net.fetch(url, init),
    onMerged: () => {
      questsChanged();
      win?.webContents.send("scav:ready", progress.mode(currentGameMode()).scavReadyAt);
    },
  });
  backup.start();
  win = createWindow();
  createTray();
  registerHotkeys();
  startLogWatcher();
  startScreenshotWatcher();
  applyLoginItem();
  handleUpdatePrompt();
  startUpdates((s) => {
    refreshTrayMenu();
    if (s.status !== "none") {
      updatePromptDue = true;
      maybePromptUpdate();
    }
  });
  // First run: open Settings so new players see what's there (and where the overlay lives: the tray).
  if (firstRun && !DEMO) openSettingsWindow();
  if (DEMO) win.webContents.once("did-finish-load", () => setTimeout(startDemo, 300));
}

/** `npm run demo`: open the price check and show the mini map at a sample spot on Customs. */
function startDemo() {
  setPriceOpen(true);
  lastFix = { x: 186.5, y: 1.2, z: -147.3, yaw: 135, at: Date.now() - 42_000, mapKey: "customs" };
  win?.webContents.send("player:fix", lastFix);
  minimapMode = "off";
  cycleMinimap();
}

// Starting the app again while it runs opens Settings (handy from the Start menu).
app.on("second-instance", () => {
  if (unlockWin) unlockWin.focus();
  else if (started) openSettingsWindow();
});
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  logWatcher?.stop();
  shotWatcher?.stop();
  squad?.stop();
  backup?.stop();
  progress?.flush();
});
app.on("window-all-closed", () => {
  // Closing the code window just before the overlay opens shouldn't quit.
  if (started && win) return;
  app.quit();
});
