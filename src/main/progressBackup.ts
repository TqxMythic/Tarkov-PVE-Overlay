// Backs up your quest progress to the overlay's own Supabase (rpc progress_sync), by itself in the
// background, so it follows you to a new PC: enter your backup code there (Settings → Backup).
// Only the SHA-256 of the code leaves this PC; only activated PCs can use it. Nothing goes anywhere else.
import { createHash } from "node:crypto";
import type { Progress } from "./progress";

const EVERY_MS = 10 * 60_000;
const SOON_MS = 30_000;

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

const ERRORS: Record<string, string> = {
  unknown: "This PC isn't activated, so it can't back up.",
  code: "That backup code isn't valid.",
  "too big": "Too much to back up.",
};

export const backupId = (code: string) => createHash("sha256").update(`tpo-backup:${code}`).digest("hex");

export class ProgressBackup {
  private timer: NodeJS.Timeout | null = null;
  private soon: NodeJS.Timeout | null = null;
  private busy: Promise<{ ok: boolean; message: string }> | null = null;
  private last: { ok: boolean; message: string } = { ok: true, message: "Not backed up yet" };

  constructor(
    private opts: {
      code: () => string | null;
      enabled: () => boolean;
      progress: () => Progress;
      machine: () => string;
      url: string;
      key: string;
      fetch: Fetch;
      /** The backup brought in progress from another PC. */
      onMerged: () => void;
    },
  ) {}

  start() {
    this.stop();
    if (!this.opts.enabled() || !this.opts.code()) return;
    this.timer = setInterval(() => void this.sync(), EVERY_MS);
    void this.sync();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.soon) clearTimeout(this.soon);
    this.timer = this.soon = null;
  }

  /** Your progress changed: back it up shortly. */
  changed() {
    if (!this.timer || this.soon) return;
    this.soon = setTimeout(() => {
      this.soon = null;
      void this.sync();
    }, SOON_MS);
  }

  status() {
    return this.last;
  }

  /** Reads the backup, merges it in, then saves the merged copy. */
  sync(): Promise<{ ok: boolean; message: string }> {
    if (!this.busy) this.busy = this.run().finally(() => (this.busy = null));
    return this.busy;
  }

  private async run(): Promise<{ ok: boolean; message: string }> {
    const code = this.opts.code();
    if (!this.opts.enabled() || !code) return (this.last = { ok: false, message: "Backup is off" });
    try {
      const id = backupId(code);
      const read = await this.call(id, null);
      if (read.error) return (this.last = { ok: false, message: ERRORS[read.error] ?? read.error });
      if (read.data && this.opts.progress().mergeBackup(read.data)) this.opts.onMerged();
      const saved = await this.call(id, this.opts.progress().snapshot());
      if (saved.error) return (this.last = { ok: false, message: ERRORS[saved.error] ?? saved.error });
      return (this.last = { ok: true, message: `Backed up at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` });
    } catch (err) {
      console.warn("Progress backup:", err);
      return (this.last = { ok: false, message: "Couldn't reach the backup server; will try again." });
    }
  }

  private async call(id: string, data: unknown): Promise<{ data?: unknown; error?: string }> {
    const res = await this.opts.fetch(`${this.opts.url}/rest/v1/rpc/progress_sync`, {
      method: "POST",
      headers: { apikey: this.opts.key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_machine: this.opts.machine(), p_id: id, p_data: data }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`progress_sync answered ${res.status}`);
    return (await res.json()) as { data?: unknown; error?: string };
  }
}
