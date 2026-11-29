// Player position from Tarkov's screenshot filenames.
//
// When you press the in-game screenshot key, Tarkov names the file with your position and facing,
// e.g. "2026-11-28[14-30]_123.45, 2.10, -56.78_0.0, 0.70711, 0.0, 0.70711_12.34 (0).png".
// We only read the filename (never the image) and can move the file to the Recycle Bin afterwards.
// Same approach as tarkov.dev + TarkovMonitor and Overwolf's Tarkov Mapper. Format and yaw maths
// follow TarkovMonitor's GameWatcher.cs.
import { EventEmitter } from "node:events";
import { existsSync, watch, type FSWatcher } from "node:fs";
import { join } from "node:path";

export interface ParsedFix {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const NAME_RE = /\d{4}-\d{2}-\d{2}\[\d{2}-\d{2}\]_?(.+) \(\d+\)\.(png|jpg)$/i;
const POS_RE =
  /(-?\d+\.\d{2}), (-?\d+\.\d{2}), (-?\d+\.\d{2})_?(-?[\d.]\.\d{1,5}), (-?[\d.]\.\d{1,5}), (-?[\d.]\.\d{1,5}), (-?[\d.]\.\d{1,5})/;

export function parseScreenshotName(name: string): ParsedFix | null {
  const m = name.match(NAME_RE);
  if (!m) return null;
  const p = m[1].match(POS_RE);
  if (!p) return null;
  const [x, y, z, rx, ry, rz, rw] = p.slice(1, 8).map(Number);
  if ([x, y, z, rx, ry, rz, rw].some((n) => !Number.isFinite(n))) return null;
  return { x, y, z, yaw: quaternionToYaw(rx, ry, rz, rw) };
}

/**
 * TarkovMonitor calls QuarternionsToYaw(x, z, y, w) with the filename's (rx, ry, rz, rw), i.e. it
 * swaps the middle two before taking the yaw. Kept identical so the arrow matches tarkov.dev.
 */
export function quaternionToYaw(rx: number, ry: number, rz: number, rw: number): number {
  const x = rx, z = ry, y = rz, w = rw;
  const sinyCosp = 2 * (w * z + x * y);
  const cosyCosp = 1 - 2 * (y * y + z * z);
  return (Math.atan2(sinyCosp, cosyCosp) * 180) / Math.PI;
}

/** Emits "fix" (ParsedFix & { file, at }) for each new position screenshot. */
export class ScreenshotWatcher extends EventEmitter {
  private watcher: FSWatcher | null = null;
  private retry: NodeJS.Timeout | null = null;
  private seen = new Set<string>();

  constructor(
    readonly folder: string,
    private onRead?: (fullPath: string) => void,
  ) {
    super();
  }

  start() {
    if (!existsSync(this.folder)) {
      // Tarkov creates the folder on the first screenshot; check again later.
      this.retry = setTimeout(() => this.start(), 10_000);
      return;
    }
    this.watcher = watch(this.folder, (_event, filename) => {
      if (!filename) return;
      const name = filename.toString();
      if (this.seen.has(name)) return;
      const fix = parseScreenshotName(name);
      if (!fix) return;
      this.seen.add(name);
      if (this.seen.size > 500) this.seen.clear();
      const full = join(this.folder, name);
      this.emit("fix", { ...fix, file: full, at: Date.now() });
      this.onRead?.(full);
    });
    this.watcher.on("error", (err) => {
      console.warn("Screenshot watcher:", err);
      this.stop();
      this.retry = setTimeout(() => this.start(), 10_000);
    });
  }

  stop() {
    this.watcher?.close();
    this.watcher = null;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
  }
}
