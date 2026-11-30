// Optional TarkovTracker sync (Settings → TarkovTracker): quests the logs say you finished or failed,
// and steps you tick, are sent to your TarkovTracker account; "Import" pulls your progress from it.
// Uses only TarkovTracker's public progress API with a token you create there (PVE_… / PVP_…).
// No Electron imports (the fetch is passed in), so the tests can use it.
import type { GameMode } from "../shared/types";
import type { StationInfo } from "./tarkovData";

export const TT_API = "https://api.tarkovtracker.org";

type Fetch = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

interface Job {
  mode: GameMode;
  path: string;
  body: unknown;
}

export class TarkovTracker {
  private queue: Job[] = [];
  private running = false;

  constructor(
    private opts: {
      token: (mode: GameMode) => string;
      version: string;
      fetch: Fetch;
      wait?: (ms: number) => Promise<void>;
    },
  ) {}

  enabled(mode: GameMode): boolean {
    return !!this.opts.token(mode);
  }

  /** A quest the logs say you finished or failed (live events only, not old logs). */
  quest(mode: GameMode, taskId: string, status: "finished" | "failed") {
    this.push({ mode, path: `/progress/task/${encodeURIComponent(taskId)}`, body: { state: status === "finished" ? "completed" : "failed" } });
  }

  /** A step you ticked or unticked in the quest tracker. */
  step(mode: GameMode, objectiveId: string, done: boolean) {
    this.push({ mode, path: `/progress/task/objective/${encodeURIComponent(objectiveId)}`, body: { state: done ? "completed" : "uncompleted" } });
  }

  /** Reads your TarkovTracker progress for this mode. */
  async read(mode: GameMode, stations: StationInfo[]): Promise<TrackerProgress> {
    const res = await this.request(mode, "GET", "/progress");
    if (res.status === 401 || res.status === 403) throw new Error("TarkovTracker didn't accept that token.");
    if (!res.ok) throw new Error(`TarkovTracker answered ${res.status}.`);
    return parseProgress(await res.json(), stations);
  }

  private push(job: Job) {
    if (!this.enabled(job.mode)) return;
    // The free tier allows 100 writes a day; never let a backlog grow without limit.
    if (this.queue.length >= 50) this.queue.shift();
    this.queue.push(job);
    void this.run();
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const job = this.queue.shift()!;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await this.request(job.mode, "POST", job.path, job.body);
            if (res.status === 429 && attempt === 0) {
              const secs = Number(res.headers.get("retry-after")) || 60;
              await this.wait(Math.min(secs, 600) * 1000);
              continue;
            }
            if (!res.ok) console.warn(`TarkovTracker ${job.path}: ${res.status}`);
          } catch (err) {
            console.warn("TarkovTracker:", err);
          }
          break;
        }
      }
    } finally {
      this.running = false;
    }
  }

  private request(mode: GameMode, method: string, path: string, body?: unknown) {
    return this.opts.fetch(`${TT_API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.opts.token(mode)}`,
        "User-Agent": `TarkovPVEOverlay/${this.opts.version}`,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  }

  private wait(ms: number) {
    return this.opts.wait ? this.opts.wait(ms) : new Promise<void>((r) => setTimeout(r, ms));
  }
}

export interface TrackerProgress {
  finished: string[];
  steps: string[];
  /** Station id → highest level TarkovTracker says is built. */
  hideout: Record<string, number>;
}

/** Turns GET /progress into what Progress.importProgress takes. Unknown shapes give empty lists. */
export function parseProgress(raw: unknown, stations: StationInfo[]): TrackerProgress {
  const data = ((raw as any)?.data ?? raw ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && typeof (x as any).id === "string") : []) as any[];
  const finished = list(data.tasksProgress).filter((t) => t.complete === true && t.failed !== true).map((t) => t.id as string);
  const steps = list(data.taskObjectivesProgress).filter((o) => o.complete === true).map((o) => o.id as string);
  const levelOf = new Map<string, { station: string; level: number }>();
  for (const st of stations) for (const l of st.levels) if (l.id) levelOf.set(l.id, { station: st.id, level: l.level });
  const hideout: Record<string, number> = {};
  for (const m of list(data.hideoutModulesProgress)) {
    const hit = m.complete === true ? levelOf.get(m.id) : undefined;
    if (hit && hit.level > (hideout[hit.station] ?? 0)) hideout[hit.station] = hit.level;
  }
  return { finished, steps, hideout };
}
