import { app } from "electron";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Settings } from "../shared/types";

export const DEFAULT_SETTINGS: Settings = {
  gameMode: "pve",
  panelOpacity: 0.8,
  uiScale: 1,
  show: { clock: true, banner: true, betweenAuto: true, tracker: true },
  tracker: { onlyThisMap: true, autoTrack: false },
  hotkeys: {
    togglePanels: "F7",
    priceCheck: "F5",
    minimap: "F6",
    between: "F8",
    quests: "F9",
    settings: "F10",
    ammo: "F11",
    mapZoom: "F4",
  },
  startWithWindows: false,
  display: 0,
  eftLogsPath: null,
  minimap: { shape: "circle", radiusMeters: 120, size: 170, fullSize: 420, startMode: "off", holdToPeek: true, questMarkers: true, questColor: "#a8966a", bossMarkers: true, mineMarkers: true, sniperMarkers: true, keyMarkers: true, trail: true, loot: { safe: true, pc: true, stash: true, med: true, weapon: false } },
  alerts: { matchFound: true, raidStarting: true, scavReady: true, failedQuest: true, volume: 0.6, scavCooldownMin: 0 },
  squad: { name: "", code: null },
  tarkovTracker: { pve: "", regular: "" },
  screenshots: { folder: null, recycleAfterRead: true },
};

export function settingsPath(): string {
  return join(app.getPath("userData"), "settings.json");
}

/** Reads settings.json from the user data folder, writing the defaults the first time. */
/** True when this is the first run (no settings file yet). */
export let firstRun = false;

export function loadSettings(): Settings {
  const file = settingsPath();
  if (!existsSync(file)) {
    firstRun = true;
    writeSettings(DEFAULT_SETTINGS);
    return structuredClone(DEFAULT_SETTINGS);
  }
  try {
    return normalize(JSON.parse(readFileSync(file, "utf8")));
  } catch (err) {
    console.error(`Could not read ${file}, using defaults:`, err);
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function writeSettings(s: Settings) {
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(settingsPath(), JSON.stringify(s, null, 2));
}

/**
 * Merges anything (a hand-edited file, or a patch from the Settings window) onto `base`,
 * keeping only known keys and clamping numbers to sane ranges.
 */
export function normalize(input: unknown, base: Settings = DEFAULT_SETTINGS): Settings {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, any>;
  const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, any>) : {});
  const hk = obj(raw.hotkeys), mm = obj(raw.minimap), sh = obj(raw.screenshots), show = obj(raw.show), tr = obj(raw.tracker);
  const al = obj(raw.alerts), sq = obj(raw.squad), tt = obj(raw.tarkovTracker);
  return {
    gameMode: pick(raw.gameMode, ["pve", "regular"], base.gameMode),
    panelOpacity: num(raw.panelOpacity, 0.4, 1, base.panelOpacity),
    uiScale: num(raw.uiScale, 0.7, 1.5, base.uiScale),
    show: {
      clock: bool(show.clock, base.show.clock),
      banner: bool(show.banner, base.show.banner),
      betweenAuto: bool(show.betweenAuto, base.show.betweenAuto),
      tracker: bool(show.tracker, base.show.tracker),
    },
    tracker: {
      onlyThisMap: bool(tr.onlyThisMap, base.tracker.onlyThisMap),
      autoTrack: bool(tr.autoTrack, base.tracker.autoTrack),
    },
    hotkeys: {
      togglePanels: str(hk.togglePanels, base.hotkeys.togglePanels),
      priceCheck: str(hk.priceCheck, base.hotkeys.priceCheck),
      minimap: str(hk.minimap, base.hotkeys.minimap),
      between: str(hk.between, base.hotkeys.between),
      quests: str(hk.quests, base.hotkeys.quests),
      settings: str(hk.settings, base.hotkeys.settings),
      ammo: str(hk.ammo, base.hotkeys.ammo),
      mapZoom: str(hk.mapZoom, base.hotkeys.mapZoom),
    },
    startWithWindows: bool(raw.startWithWindows, base.startWithWindows),
    display: Math.round(num(raw.display, 0, 16, base.display)),
    eftLogsPath: path(raw.eftLogsPath, base.eftLogsPath),
    minimap: {
      shape: pick(mm.shape, ["circle", "square"], base.minimap.shape),
      radiusMeters: Math.round(num(mm.radiusMeters, 40, 400, base.minimap.radiusMeters)),
      size: Math.round(num(mm.size, 120, 320, base.minimap.size)),
      fullSize: Math.round(num(mm.fullSize, 300, 700, base.minimap.fullSize)),
      startMode: pick(mm.startMode, ["off", "mini"], base.minimap.startMode),
      holdToPeek: bool(mm.holdToPeek, base.minimap.holdToPeek),
      questMarkers: bool(mm.questMarkers, base.minimap.questMarkers),
      questColor: typeof mm.questColor === "string" && /^#[0-9a-f]{6}$/i.test(mm.questColor) ? mm.questColor.toLowerCase() : base.minimap.questColor,
      bossMarkers: bool(mm.bossMarkers, base.minimap.bossMarkers),
      mineMarkers: bool(mm.mineMarkers, base.minimap.mineMarkers),
      sniperMarkers: bool(mm.sniperMarkers, base.minimap.sniperMarkers),
      keyMarkers: bool(mm.keyMarkers, base.minimap.keyMarkers),
      trail: bool(mm.trail, base.minimap.trail),
      loot: {
        safe: bool(mm.loot?.safe, base.minimap.loot.safe),
        pc: bool(mm.loot?.pc, base.minimap.loot.pc),
        stash: bool(mm.loot?.stash, base.minimap.loot.stash),
        med: bool(mm.loot?.med, base.minimap.loot.med),
        weapon: bool(mm.loot?.weapon, base.minimap.loot.weapon),
      },
    },
    alerts: {
      matchFound: bool(al.matchFound, base.alerts.matchFound),
      raidStarting: bool(al.raidStarting, base.alerts.raidStarting),
      scavReady: bool(al.scavReady, base.alerts.scavReady),
      failedQuest: bool(al.failedQuest, base.alerts.failedQuest),
      volume: num(al.volume, 0, 1, base.alerts.volume),
      scavCooldownMin: Math.round(num(al.scavCooldownMin, 0, 60, base.alerts.scavCooldownMin)),
    },
    squad: {
      name: typeof sq.name === "string" ? sq.name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 24) : base.squad.name,
      code: sq.code === null || sq.code === "" ? null : squadCode(sq.code) ?? base.squad.code,
    },
    tarkovTracker: { pve: ttToken(tt.pve, "PVE_", base.tarkovTracker.pve), regular: ttToken(tt.regular, "PVP_", base.tarkovTracker.regular) },
    screenshots: {
      folder: path(sh.folder, base.screenshots.folder),
      recycleAfterRead: bool(sh.recycleAfterRead, base.screenshots.recycleAfterRead),
    },
  };
}

function num(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}
function str(v: unknown, fallback: string): string {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : fallback;
}
function pick<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  return options.includes(v as T) ? (v as T) : fallback;
}
/** null/"" means "find it automatically". */
function path(v: unknown, fallback: string | null): string | null {
  if (v === null || v === "") return null;
  return typeof v === "string" ? v.trim().slice(0, 500) : fallback;
}

/** Squad codes look like ABCD-EFGH-JKLM (no 0/O/1/I); typed codes are tidied up. */
export function squadCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const c = v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-HJ-NP-Z2-9]{12}$/.test(c) ? `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}` : null;
}

/** A TarkovTracker token for the right mode, "" to turn it off; anything else keeps the old one. */
function ttToken(v: unknown, prefix: string, fallback: string): string {
  if (v === "" || v === null) return "";
  if (typeof v !== "string") return fallback;
  const t = v.trim();
  return t.startsWith(prefix) && /^[A-Za-z0-9_\-]{8,200}$/.test(t) ? t : fallback;
}
