// Quest progress and flea sales collected from the game logs, kept between sessions in
// %APPDATA%\tarkov-pve-overlay\progress.json. PVE and PVP are tracked separately.
import { app } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GameMode, LogEvent } from "../shared/types";

export interface QuestStatus {
  status: "started" | "failed" | "finished";
  at: number;
}
export interface Sale {
  eventId: string;
  at: number;
  itemId: string;
  count: number;
  roubles: number;
}
export interface Expired {
  eventId: string;
  at: number;
  itemId: string;
  count: number;
}
interface ModeProgress {
  quests: Record<string, QuestStatus>;
  sales: Sale[];
  expired: Expired[];
  /** Quests you picked to track, in the order you picked them. */
  tracked: string[];
  /** Quests you starred: listed first in the quest picker, but not shown in the tracker unless tracked too. */
  favorites: string[];
  /** Quest steps (objective ids) you ticked off. */
  done: string[];
  /** Station id → the level you said it's built to (Settings → Hideout). Unset = not entered. */
  hideout: Record<string, number>;
  /** When your scav is ready again (ms since epoch), from your last scav raid. */
  scavReadyAt: number | null;
}
interface ProgressFile {
  version: 1;
  /** Older log folders already read. */
  backfilled: string[];
  modes: Record<GameMode, ModeProgress>;
  /** When your progress last changed on this PC (ms), for the cloud backup. */
  changedAt?: number;
}

/** What goes into the cloud backup. */
export interface ProgressBackup {
  changedAt: number;
  modes: Record<GameMode, ModeProgress>;
}

const KEEP_SALES = 500;
const empty = (): ModeProgress => ({ quests: {}, sales: [], expired: [], tracked: [], favorites: [], done: [], hideout: {}, scavReadyAt: null });

export class Progress {
  private data: ProgressFile;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(private file = join(app.getPath("userData"), "progress.json")) {
    this.data = { version: 1, backfilled: [], modes: { pve: empty(), regular: empty() } };
    if (existsSync(file)) {
      try {
        const raw = JSON.parse(readFileSync(file, "utf8"));
        this.data = {
          version: 1,
          backfilled: Array.isArray(raw.backfilled) ? raw.backfilled : [],
          modes: { pve: clean(raw.modes?.pve), regular: clean(raw.modes?.regular) },
          changedAt: typeof raw.changedAt === "number" ? raw.changedAt : 0,
        };
      } catch (err) {
        console.warn("Could not read progress.json, starting fresh:", err);
      }
    }
  }

  get backfilled(): Set<string> {
    return new Set(this.data.backfilled);
  }

  markBackfilled(folders: string[]) {
    this.data.backfilled = [...new Set([...this.data.backfilled, ...folders])];
    this.write();
  }

  /**
   * Applies events; safe to call with the same events twice. Returns true if anything changed.
   * A quest the logs say you finished or failed stops being tracked; with autoTrack, one you
   * started starts being tracked (only for events newer than `autoTrackAfter`, not old backfill).
   */
  apply(events: LogEvent[], opts: { autoTrack?: boolean; autoTrackAfter?: number } = {}): boolean {
    let changed = false;
    for (const e of events) {
      // Events from before the logs said PVE or PVP can't be placed; skip them.
      if (e.mode === "unknown") continue;
      const m = this.data.modes[e.mode];
      if (e.kind === "quest") {
        const cur = m.quests[e.taskId];
        if (!cur || cur.at <= e.at) {
          if (!cur || cur.status !== e.status || cur.at !== e.at) changed = true;
          m.quests[e.taskId] = { status: e.status, at: e.at };
          if (e.status !== "started" && m.tracked.includes(e.taskId)) {
            m.tracked = m.tracked.filter((id) => id !== e.taskId);
            changed = true;
          }
          if (e.status === "finished" && m.favorites.includes(e.taskId)) {
            m.favorites = m.favorites.filter((id) => id !== e.taskId);
            changed = true;
          }
          if (e.status === "started" && opts.autoTrack && e.at > (opts.autoTrackAfter ?? 0) && !m.tracked.includes(e.taskId)) {
            m.tracked.push(e.taskId);
            changed = true;
          }
        }
      } else if (e.kind === "flea-sold") {
        if (m.sales.some((s) => s.eventId === e.eventId)) continue;
        m.sales.push({ eventId: e.eventId, at: e.at, itemId: e.itemId, count: e.count, roubles: e.roubles });
        m.sales = m.sales.sort((a, b) => a.at - b.at).slice(-KEEP_SALES);
        changed = true;
      } else if (e.kind === "flea-expired") {
        if (m.expired.some((s) => s.eventId === e.eventId)) continue;
        m.expired.push({ eventId: e.eventId, at: e.at, itemId: e.itemId, count: e.count });
        m.expired = m.expired.sort((a, b) => a.at - b.at).slice(-KEEP_SALES);
        changed = true;
      }
    }
    // Log events are merged with the backup by themselves, so they don't count as "your" change
    // (a new PC reading old logs mustn't win over the backup's tracked quests).
    if (changed) this.write();
    return changed;
  }

  setTracked(mode: GameMode, taskId: string, on: boolean): boolean {
    const m = this.data.modes[mode];
    const has = m.tracked.includes(taskId);
    if (has === on) return false;
    m.tracked = on ? [...m.tracked, taskId] : m.tracked.filter((id) => id !== taskId);
    this.saveSoon();
    return true;
  }

  setFavorite(mode: GameMode, taskId: string, on: boolean): boolean {
    const m = this.data.modes[mode];
    const has = m.favorites.includes(taskId);
    if (has === on) return false;
    m.favorites = on ? [...m.favorites, taskId] : m.favorites.filter((id) => id !== taskId);
    this.saveSoon();
    return true;
  }

  setStepDone(mode: GameMode, stepId: string, on: boolean): boolean {
    const m = this.data.modes[mode];
    const has = m.done.includes(stepId);
    if (has === on) return false;
    m.done = on ? [...m.done, stepId] : m.done.filter((id) => id !== stepId);
    this.saveSoon();
    return true;
  }

  setHideoutLevel(mode: GameMode, stationId: string, level: number): boolean {
    const m = this.data.modes[mode];
    if (m.hideout[stationId] === level) return false;
    m.hideout = { ...m.hideout, [stationId]: level };
    this.saveSoon();
    return true;
  }

  setScavReadyAt(mode: GameMode, at: number | null): boolean {
    const m = this.data.modes[mode];
    if (m.scavReadyAt === at) return false;
    m.scavReadyAt = at;
    this.saveSoon();
    return true;
  }

  mode(mode: GameMode): ModeProgress {
    return this.data.modes[mode];
  }

  /** Everything the cloud backup keeps. */
  snapshot(): ProgressBackup {
    return { changedAt: this.data.changedAt ?? 0, modes: this.data.modes };
  }

  /**
   * Merges a backup from the cloud (this or another PC). What the game logged (quest statuses, flea
   * sales) is merged; your own picks (tracked, starred, ticked steps, hideout levels, scav timer)
   * follow whichever copy changed last. Returns true if anything here changed.
   */
  mergeBackup(raw: unknown): boolean {
    const r = raw && typeof raw === "object" ? (raw as Record<string, any>) : null;
    if (!r || !r.modes || typeof r.modes !== "object") return false;
    const before = JSON.stringify(this.data.modes);
    const remoteNewer = typeof r.changedAt === "number" && r.changedAt > (this.data.changedAt ?? 0);
    for (const mode of ["pve", "regular"] as const) {
      const m = this.data.modes[mode];
      const o = clean(r.modes[mode]);
      for (const [id, q] of Object.entries(o.quests)) {
        if (!q || typeof q !== "object" || !["started", "failed", "finished"].includes(q.status) || typeof q.at !== "number") continue;
        if (!m.quests[id] || m.quests[id].at < q.at) m.quests[id] = { status: q.status, at: q.at };
      }
      const byEvent = <T extends { eventId: string; at: number }>(a: T[], b: T[]) =>
        [...new Map([...a, ...b].filter((x) => x && typeof x.eventId === "string").map((x) => [x.eventId, x] as const)).values()].sort((x, y) => x.at - y.at).slice(-KEEP_SALES);
      m.sales = byEvent(m.sales, o.sales);
      m.expired = byEvent(m.expired, o.expired);
      if (remoteNewer) {
        m.tracked = o.tracked;
        m.favorites = o.favorites;
        m.done = o.done;
        m.hideout = o.hideout;
        m.scavReadyAt = o.scavReadyAt;
      }
      // A quest the logs say is done is never tracked.
      m.tracked = m.tracked.filter((id) => !m.quests[id] || m.quests[id].status === "started");
    }
    if (remoteNewer) this.data.changedAt = r.changedAt;
    const changed = JSON.stringify(this.data.modes) !== before;
    if (changed) this.write();
    return changed;
  }

  /** Saves soon, and notes that your progress changed (for the cloud backup). */
  private saveSoon() {
    this.data.changedAt = Date.now();
    this.write();
  }

  private write() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        writeFileSync(this.file, JSON.stringify(this.data));
      } catch (err) {
        console.warn("Could not save progress.json:", err);
      }
    }, 1000);
  }

  flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      writeFileSync(this.file, JSON.stringify(this.data));
    }
  }
}

/** Fills in anything missing from an older or hand-edited progress.json. */
function clean(raw: any): ModeProgress {
  const m = { ...empty(), ...(raw && typeof raw === "object" ? raw : {}) };
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : []);
  m.tracked = ids(m.tracked);
  m.favorites = ids(m.favorites);
  m.done = ids(m.done);
  if (!Array.isArray(m.sales)) m.sales = [];
  if (!Array.isArray(m.expired)) m.expired = [];
  if (!m.quests || typeof m.quests !== "object") m.quests = {};
  const h: Record<string, number> = {};
  if (m.hideout && typeof m.hideout === "object")
    for (const [k, v] of Object.entries(m.hideout)) if (typeof v === "number" && v >= 0 && v <= 10) h[k] = Math.round(v);
  m.hideout = h;
  m.scavReadyAt = typeof m.scavReadyAt === "number" && Number.isFinite(m.scavReadyAt) ? m.scavReadyAt : null;
  return m;
}
