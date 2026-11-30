// Raid detection from the log files Tarkov writes to disk.
//
// Read-only and file-based, the same approach TarkovMonitor has used openly for years:
// no game memory, no injection, no network sniffing. Line formats follow TarkovMonitor's
// GameWatcher.cs (github.com/the-hideout/TarkovMonitor).
//
// Note: Tarkov does not write these logs during a raid, only around it. So we know when a raid
// starts and ends, but nothing that happens inside it.
import { EventEmitter } from "node:events";
import { execFile } from "node:child_process";
import { existsSync, promises as fs } from "node:fs";
import { basename, join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { LogEvent, RaidPhase, RaidState, SessionMode } from "../shared/types";
import { logIdToMapKey } from "./mapData";

const POLL_MS = 1000;
/** Backend calls the client makes when a raid is over (PVE "local" raids and offline raids). */
const RAID_END_REQUESTS = ["/client/match/local/end", "/client/match/offline/end"];
/**
 * Calls the client makes once it's back in the menus (profile and quests are reloaded after every
 * raid). They end a raid that ended without a result line, e.g. when the player died.
 */
const BACK_IN_MENU_REQUESTS = ["/client/game/profile/list", "/client/quest/list"];
const RESCAN_FOLDER_MS = 10_000;
/** A raid "in progress" older than this at startup is treated as stale. */
const STALE_RAID_MS = 3 * 3600_000;
/** The client logs each raid-end call more than once (request and response); count one per minute. */
const END_DEBOUNCE_MS = 60_000;
/** Raids that ended without their start being seen before the overlay warns that the logs changed. */
const MISSED_RAIDS_WARN = 2;
/** Application-log lines with no "Session mode" line before the overlay warns. */
const NO_MODE_WARN_LINES = 3000;
/** The fields of RaidState that line() can change, compared to tell whether a line changed anything. */
const TRACKED: (keyof RaidState)[] = ["sessionMode", "phase", "mapId", "mapName", "mapKey", "queueSeconds", "loadSeconds", "raidId", "startedAt", "endedAt", "raidType", "logWarning"];

/** Map ids as they appear in "Location: <id>" and in UserMatchOver. */
const MAP_NAMES: Record<string, string> = {
  bigmap: "Customs",
  factory4_day: "Factory",
  factory4_night: "Night Factory",
  woods: "Woods",
  shoreline: "Shoreline",
  interchange: "Interchange",
  laboratory: "The Lab",
  rezervbase: "Reserve",
  lighthouse: "Lighthouse",
  tarkovstreets: "Streets",
  sandbox: "Ground Zero",
  sandbox_high: "Ground Zero",
  labyrinth: "The Labyrinth",
};

/** Best guess from the scene bundle name, used until the authoritative "Location:" line arrives. */
const SCENE_HINTS: [RegExp, string][] = [
  [/factory/i, "factory4_day"],
  [/customs|bigmap/i, "bigmap"],
  [/woods/i, "woods"],
  [/shoreline/i, "shoreline"],
  [/shopping_mall|interchange/i, "interchange"],
  [/laboratory/i, "laboratory"],
  [/rezerv|reserve/i, "rezervbase"],
  [/lighthouse/i, "lighthouse"],
  [/city|streets/i, "tarkovstreets"],
  [/sandbox/i, "sandbox"],
  [/labyrinth/i, "labyrinth"],
];

const UNINSTALL_KEYS = [
  "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov",
  "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov",
  "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov",
  "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 3932890",
  "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 3932890",
];

const FALLBACK_INSTALLS = [
  "C:\\Battlestate Games\\EFT",
  "C:\\Battlestate Games\\Escape from Tarkov",
  "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Escape from Tarkov",
  "C:\\Program Files\\Steam\\steamapps\\common\\Escape from Tarkov",
];

export function mapName(id: string | null): string | null {
  if (!id) return null;
  return MAP_NAMES[id.toLowerCase()] ?? id;
}

export function initialState(): RaidState {
  return {
    logsPath: null,
    logsFound: false,
    sessionMode: "unknown",
    phase: "idle",
    mapId: null,
    mapName: null,
    mapKey: null,
    queueSeconds: null,
    loadSeconds: null,
    raidId: null,
    startedAt: null,
    endedAt: null,
    raidType: null,
    logWarning: null,
    updatedAt: Date.now(),
  };
}

/** Pure parser: feed it log lines, read .state. Kept separate from file I/O so it can be tested. */
/** Chat message types in notifications logs (TarkovMonitor's MessageType). */
const MSG_FLEA = 4;
const MSG_TASK_STARTED = 10;
const MSG_TASK_FAILED = 11;
const MSG_TASK_FINISHED = 12;
const TPL_FLEA_SOLD = "5bdabfb886f7743e152e867e";
const TPL_FLEA_EXPIRED = "5bdabfe486f7743e1665df6e";
const ROUBLES = "5449016a4bdc2d6f028b456f";

export class RaidParser {
  state: RaidState = initialState();
  /** Quest and flea events found so far; the caller drains this. */
  events: LogEvent[] = [];
  /** When the session mode changed, so events can be tagged PVE or PVP by their time. */
  private modeHistory: { at: number; mode: SessionMode }[] = [];
  /** A JSON block being collected after a "ChatMessageReceived" line. */
  private json: { at: number; lines: string[] } | null = null;
  /**
   * Log health, for spotting a Tarkov patch that changed the log lines. Only counted once `live`
   * is set (after the startup catch-up), because files read one after another arrive out of order.
   */
  live = false;
  private appLines = 0;
  private sawMode = false;
  private sawStart = false;
  private lastEndAt = 0;
  private missedRaids = 0;
  /** Your PMC profile id ("SelectedProfile ProfileId:…"); a raid created for another profile is a scav raid. */
  private pmcProfile: string | null = null;

  /** Returns true if the line changed the state. */
  line(raw: string): boolean {
    // JSON payloads follow their log line, from a line starting "{" to one starting "}".
    if (this.json) {
      if (/^\d{4}-\d{2}-\d{2} /.test(raw)) this.json = null; // a new entry began: payload missing
      else {
        this.json.lines.push(raw);
        if (raw.startsWith("}")) {
          this.chatMessage(this.json.lines.join("\n"), this.json.at);
          this.json = null;
        }
        return false;
      }
    }

    const s = this.state;
    const before = TRACKED.map((k) => s[k]);
    const at = parseTimestamp(raw) ?? Date.now();
    if (raw.includes("|application|")) this.appLines++;

    const mode = raw.match(/Session mode: ([^\s|]+)/);
    if (mode) {
      s.sessionMode = toSessionMode(mode[1]);
      this.modeHistory.push({ at, mode: s.sessionMode });
      this.sawMode = true;
    }
    if (raw.includes("Got notification | ChatMessageReceived")) this.json = { at, lines: [] };
    const selected = raw.includes("SelectedProfile") ? raw.match(/SelectedProfile ProfileId:\s*([0-9a-f]{24})/i) : null;
    if (selected) this.pmcProfile = selected[1].toLowerCase();

    if (raw.includes("application|scene preset path:")) {
      const scene = raw.match(/scene preset path:maps\/([a-zA-Z0-9_]+)\.bundle/)?.[1] ?? "";
      const hint = SCENE_HINTS.find(([re]) => re.test(scene))?.[1] ?? null;
      this.reset("loading");
      s.mapId = hint;
      s.mapName = mapName(hint);
      s.mapKey = logIdToMapKey(hint);
    } else if (raw.includes("application|LocationLoaded")) {
      const t = raw.match(/LocationLoaded:[0-9.,]+ real:([0-9.,]+)/)?.[1];
      if (t) s.loadSeconds = toSeconds(t);
      s.phase = "matching";
    } else if (raw.includes("application|MatchingCompleted")) {
      const t = raw.match(/MatchingCompleted:[0-9.,]+ real:([0-9.,]+)/)?.[1];
      if (t) s.queueSeconds = toSeconds(t);
    } else if (raw.includes("application|TRACE-NetworkGameCreate profileStatus")) {
      const id = raw.match(/Location: ([^,]+)/)?.[1]?.trim() ?? null;
      if (id) {
        s.mapId = id;
        s.mapName = mapName(id);
        s.mapKey = logIdToMapKey(id);
      }
      s.raidId = raw.match(/shortId: ([A-Z0-9]{6})/)?.[1] ?? s.raidId;
      const profile = raw.match(/Profileid: ([0-9a-f]{24})/i)?.[1]?.toLowerCase();
      if (profile && this.pmcProfile) s.raidType = profile === this.pmcProfile ? "pmc" : "scav";
      if (s.phase === "idle" || s.phase === "ended" || s.phase === "loading") s.phase = "matching";
    } else if (raw.includes("application|GameStarting")) {
      s.phase = "starting";
    } else if (raw.includes("application|GameStarted")) {
      s.phase = "in-raid";
      s.startedAt = at;
      this.sawStart = true;
    } else if (raw.includes("application|Network game matching aborted") || raw.includes("application|Network game matching cancelled")) {
      this.reset("idle");
    } else if (raw.includes("Got notification | UserMatchOver") || RAID_END_REQUESTS.some((u) => raw.includes(u))) {
      this.raidEndSeen(at);
      // PVP raids end with a UserMatchOver push; PVE raids are hosted on your PC, so the end only
      // shows as the client reporting the result to the backend. Logs are read file by file at
      // startup, so ignore an end that's older than the raid we're in.
      const live = s.phase === "in-raid" || s.phase === "starting" || s.phase === "matching";
      if (live && (!s.startedAt || at >= s.startedAt)) {
        s.phase = "ended";
        s.endedAt = at;
      }
    } else if (s.phase === "in-raid" && s.startedAt && at > s.startedAt && BACK_IN_MENU_REQUESTS.some((u) => raw.includes(u))) {
      s.phase = "ended";
      s.endedAt = at;
    }

    if (this.live) s.logWarning = this.warning();
    const changed = TRACKED.some((k, i) => s[k] !== before[i]);
    if (changed) s.updatedAt = at;
    return changed;
  }

  /** Counts raids whose end showed up in the logs although their start didn't. */
  private raidEndSeen(at: number) {
    if (at - this.lastEndAt < END_DEBOUNCE_MS) return;
    this.lastEndAt = at;
    if (!this.live) return;
    if (this.sawStart) this.missedRaids = 0;
    else this.missedRaids++;
    this.sawStart = false;
  }

  /** The game restarted (new log folder): start the health counts over. */
  newSession() {
    this.live = false;
    this.appLines = 0;
    this.sawMode = false;
    this.sawStart = false;
    this.missedRaids = 0;
    this.state.logWarning = null;
  }

  private warning(): string | null {
    if (this.missedRaids >= MISSED_RAIDS_WARN) return "Raid starts aren't showing up in the game's logs. A Tarkov patch may have changed them; the overlay needs an update.";
    if (!this.sawMode && this.appLines >= NO_MODE_WARN_LINES) return "The game's logs don't say PVE or PVP any more. A Tarkov patch may have changed them; the overlay needs an update.";
    return null;
  }

  /** The mode the game was in at time `at` (logs from different files arrive out of order). */
  modeAt(at: number): SessionMode {
    let mode: SessionMode = this.state.sessionMode;
    for (const h of this.modeHistory) if (h.at <= at) mode = h.mode;
    return mode;
  }

  private chatMessage(text: string, at: number) {
    let obj: any;
    try {
      obj = JSON.parse(text);
    } catch {
      return;
    }
    const m = obj?.message;
    if (!m || typeof m.type !== "number") return;
    const templateId = String(m.templateId ?? "");
    const eventId = String(obj.eventId ?? m._id ?? `${at}-${templateId}`);
    const mode = this.modeAt(at);

    if (m.type >= MSG_TASK_STARTED && m.type <= MSG_TASK_FINISHED) {
      const taskId = templateId.split(" ")[0];
      if (!taskId) return;
      const status = m.type === MSG_TASK_STARTED ? "started" : m.type === MSG_TASK_FAILED ? "failed" : "finished";
      this.events.push({ kind: "quest", eventId, at, mode, taskId, status });
    } else if (m.type === MSG_FLEA) {
      const items: any[] = Array.isArray(m.items?.data) ? m.items.data : [];
      if (templateId.startsWith(TPL_FLEA_SOLD)) {
        // Large payments arrive as several stacks of roubles.
        const roubles = items.filter((i) => i?._tpl === ROUBLES).reduce((sum, i) => sum + (i.upd?.StackObjectsCount ?? 1), 0);
        this.events.push({
          kind: "flea-sold",
          eventId,
          at,
          mode,
          itemId: String(m.systemData?.soldItem ?? ""),
          count: Number(m.systemData?.itemCount ?? 1),
          roubles,
        });
      } else if (templateId.startsWith(TPL_FLEA_EXPIRED)) {
        const first = items[0];
        this.events.push({ kind: "flea-expired", eventId, at, mode, itemId: String(first?._tpl ?? ""), count: Number(first?.upd?.StackObjectsCount ?? 1) });
      }
    }
  }

  private reset(phase: RaidPhase) {
    Object.assign(this.state, {
      phase,
      mapId: null,
      mapName: null,
      mapKey: null,
      queueSeconds: null,
      loadSeconds: null,
      raidId: null,
      startedAt: null,
      endedAt: null,
      raidType: null,
    } satisfies Partial<RaidState>);
  }
}

function toSessionMode(raw: string): SessionMode {
  const r = raw.toLowerCase();
  if (r === "pve") return "pve";
  if (r === "regular" || r === "pvp" || r === "pvpseason") return "regular";
  return "unknown";
}

function toSeconds(s: string): number {
  return Math.round(parseFloat(s.replace(",", ".")) * 10) / 10;
}

/** "2026-11-28 14:30:01.123 -06:00|..." → ms since epoch. */
export function parseTimestamp(line: string): number | null {
  const m = line.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}\.\d{3})(?: ([+-]\d{2}:\d{2}))?\|/);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}${m[3] ?? ""}`);
  return Number.isNaN(t) ? null : t;
}

interface Tail {
  path: string;
  offset: number;
  rest: string;
  /** Keeps a character that's split between two reads in one piece. */
  decoder: StringDecoder;
  /** Everything written so far has been read. */
  caughtUp: boolean;
}

/**
 * Finds the EFT Logs folder, follows the newest log_* folder's application and notifications
 * logs, and emits "state" (RaidState) whenever something changes.
 */
export class LogWatcher extends EventEmitter {
  private parser = new RaidParser();
  private tails: Tail[] = [];
  private folder: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private lastRescan = 0;
  private busy = false;

  constructor(
    private customLogsPath: string | null,
    private rescanMs = RESCAN_FOLDER_MS,
  ) {
    super();
  }

  get state(): RaidState {
    return this.parser.state;
  }

  private drainEvents() {
    if (!this.parser.events.length) return;
    const events = this.parser.events;
    this.parser.events = [];
    this.emit("events", events);
  }

  /**
   * Reads quest and flea events from older log folders (Tarkov keeps several sessions), so the
   * quest list isn't empty the first time. `done` lists folders already read; returns new ones.
   */
  async backfill(done: Set<string>): Promise<string[]> {
    const logs = this.parser.state.logsPath;
    if (!logs) return [];
    const folders = (await listLogFolders(logs)).filter((f) => f !== (this.folder ? basename(this.folder) : "") && !done.has(f));
    for (const name of folders) {
      const p = new RaidParser();
      // Application log first so events can be tagged with the mode the game was in.
      // Quest and flea events are in the notifications log and the mode in the application log; the
      // backend log is by far the biggest and has neither, so it's skipped here.
      const files = (await findLogFiles(join(logs, name)))
        .filter((f) => !/backend(_\d+)?\.log$/.test(f))
        .sort((a, b) => Number(/notifications/.test(a)) - Number(/notifications/.test(b)));
      for (const f of files) {
        const text = await fs.readFile(f, "utf8").catch(() => "");
        for (const l of text.split(/\r?\n/)) if (l) p.line(l);
      }
      if (p.events.length) this.emit("events", p.events);
    }
    return folders;
  }

  async start() {
    const logs = await findLogsFolder(this.customLogsPath);
    this.parser.state.logsPath = logs;
    this.parser.state.logsFound = !!logs;
    if (logs) {
      await this.rescan(logs, true);
      // A raid that "started" hours ago and never ended means the game closed mid-raid.
      const s = this.parser.state;
      if ((s.phase === "in-raid" || s.phase === "starting") && s.startedAt && Date.now() - s.startedAt > STALE_RAID_MS) s.phase = "idle";
    }
    this.emit("state", this.state);
    this.timer = setInterval(() => void this.poll(), POLL_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async poll() {
    if (this.busy || !this.parser.state.logsPath) return;
    this.busy = true;
    try {
      let changed = false;
      if (Date.now() - this.lastRescan > this.rescanMs) changed = await this.rescan(this.parser.state.logsPath, false);
      for (const t of this.tails) if (await this.readNew(t)) changed = true;
      // Health checks start once the backlog is read: before that, lines from different files
      // arrive out of order.
      if (!this.parser.live && this.tails.every((t) => t.caughtUp)) this.parser.live = true;
      // Safety net: no PVE or PVP raid lasts this long, so the end was missed (e.g. the game closed).
      const s = this.parser.state;
      if (s.phase === "in-raid" && s.startedAt && Date.now() - s.startedAt > STALE_RAID_MS) {
        s.phase = "idle";
        s.updatedAt = Date.now();
        changed = true;
      }
      if (changed) this.emit("state", this.state);
    } catch (err) {
      console.warn("Log watcher:", err);
    } finally {
      this.busy = false;
    }
  }

  /** Switches to the newest log_* folder (a new one appears each time the game starts). */
  private async rescan(logsPath: string, initial: boolean): Promise<boolean> {
    this.lastRescan = Date.now();
    const latest = await latestLogFolder(logsPath);
    if (!latest) return false;
    if (latest === this.folder) {
      // Tarkov starts a new numbered file (backend_001.log, …) when a log grows large. The raid-end
      // calls are in the backend log, so a long session used to lose them until the overlay restarted.
      const known = new Set(this.tails.map((t) => t.path));
      const added = (await findLogFiles(latest)).filter((p) => !known.has(p)).sort();
      let changed = false;
      for (const path of added) {
        const t: Tail = { path, offset: 0, rest: "", decoder: new StringDecoder("utf8"), caughtUp: false };
        this.tails.push(t);
        if (await this.readNew(t)) changed = true;
      }
      return changed;
    }
    this.folder = latest;
    const files = await findLogFiles(latest);
    // On first start, read the existing files to catch up on mode and the last raid.
    // When the game restarts later, the new files are read from the start as well.
    this.tails = files.map((path) => ({ path, offset: 0, rest: "", decoder: new StringDecoder("utf8"), caughtUp: false }));
    if (!initial) this.parser.newSession();
    let changed = false;
    for (const t of this.tails) if (await this.readNew(t)) changed = true;
    return changed || !initial;
  }

  private async readNew(t: Tail): Promise<boolean> {
    let size: number;
    try {
      size = (await fs.stat(t.path)).size;
    } catch {
      return false;
    }
    if (size < t.offset) {
      t.offset = 0;
      t.rest = "";
      t.decoder = new StringDecoder("utf8");
    }
    if (size === t.offset) {
      t.caughtUp = true;
      return false;
    }
    const fh = await fs.open(t.path, "r");
    try {
      const len = Math.min(size - t.offset, 8 * 1024 * 1024);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, t.offset);
      t.offset += len;
      t.caughtUp = t.offset >= size;
      const text = t.rest + t.decoder.write(buf);
      const lines = text.split(/\r?\n/);
      t.rest = lines.pop() ?? "";
      let changed = false;
      for (const l of lines) if (l && this.parser.line(l)) changed = true;
      this.drainEvents();
      return changed;
    } finally {
      await fh.close();
    }
  }
}

async function findLogsFolder(custom: string | null): Promise<string | null> {
  const installs = custom ? [] : [...(await registryInstallLocations()), ...FALLBACK_INSTALLS];
  const candidates = custom ? [custom, join(custom, "Logs"), join(custom, "build", "Logs")] : installs.flatMap((i) => [join(i, "Logs"), join(i, "build", "Logs")]);
  for (const c of candidates) {
    if (existsSync(c) && (await latestLogFolder(c))) return c;
  }
  return null;
}

function registryInstallLocations(): Promise<string[]> {
  if (process.platform !== "win32") return Promise.resolve([]);
  return Promise.all(
    UNINSTALL_KEYS.map(
      (key) =>
        new Promise<string | null>((resolve) => {
          execFile("reg", ["query", key, "/v", "InstallLocation"], { windowsHide: true }, (err, stdout) => {
            if (err) return resolve(null);
            resolve(stdout.match(/InstallLocation\s+REG_\w+\s+(.+)/)?.[1]?.trim() ?? null);
          });
        }),
    ),
  ).then((r) => [...new Set(r.filter((x): x is string => !!x))]);
}

/** log_* folder names, oldest first (names start with log_YYYY.MM.DD_HH-MM-SS). */
async function listLogFolders(logsPath: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(logsPath, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && e.name.startsWith("log_")).map((e) => e.name).sort();
  } catch {
    return [];
  }
}

async function latestLogFolder(logsPath: string): Promise<string | null> {
  const dirs = await listLogFolders(logsPath);
  return dirs.length ? join(logsPath, dirs[dirs.length - 1]) : null;
}

async function findLogFiles(folder: string, depth = 0): Promise<string[]> {
  const out: string[] = [];
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const p = join(folder, e.name);
    if (e.isDirectory() && depth < 2) out.push(...(await findLogFiles(p, depth + 1)));
    else if (/(application|notifications|backend)(_\d+)?\.log$/.test(e.name)) out.push(p);
  }
  return out;
}
