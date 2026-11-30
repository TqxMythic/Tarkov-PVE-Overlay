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
    this.saveSoon();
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
    if (changed) this.saveSoon();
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

  /**
   * Progress read from TarkovTracker: quests it says are done count as finished (logs newer than
   * what we knew still win), its ticked steps are ticked, and hideout levels only ever go up.
   * Returns how many things changed.
   */
  importProgress(mode: GameMode, p: { finished: string[]; steps: string[]; hideout: Record<string, number> }): { quests: number; steps: number; stations: number } {
    const m = this.data.modes[mode];
    let quests = 0, steps = 0, stations = 0;
    for (const id of p.finished) {
      const cur = m.quests[id];
      if (cur?.status === "finished") continue;
      m.quests[id] = { status: "finished", at: cur?.at ?? 0 };
      m.tracked = m.tracked.filter((t) => t !== id);
      quests++;
    }
    const done = new Set(m.done);
    for (const id of p.steps) if (!done.has(id)) (done.add(id), steps++);
    m.done = [...done];
    for (const [id, lvl] of Object.entries(p.hideout)) {
      if (lvl > (m.hideout[id] ?? 0) && lvl <= 10) {
        m.hideout = { ...m.hideout, [id]: lvl };
        stations++;
      }
    }
    if (quests || steps || stations) this.saveSoon();
    return { quests, steps, stations };
  }

  mode(mode: GameMode): ModeProgress {
    return this.data.modes[mode];
  }

  private saveSoon() {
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
