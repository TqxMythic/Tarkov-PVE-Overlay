// Squads: friends who share a squad code see what each other still needs (quest and hideout items).
// Goes through the overlay's own Supabase database (rpc squad_sync), only from activated PCs.
// The needs are built from this PC's progress; nothing from the game itself is shared.
import { net } from "electron";
import { randomInt } from "node:crypto";
import type { GameMode, SquadNeeds, SquadView } from "../shared/types";
import { SUPABASE_KEY, SUPABASE_URL } from "./dbConfig";
import { machineId } from "./access";
import { buildNeeds } from "./squadNeeds";
import type { Progress } from "./progress";
import { getHideout, getTasks } from "./tarkovData";

const SYNC_MS = 3 * 60_000;
const SOON_MS = 20_000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A new random code like ABCD-EFGH-JKLM (about 60 bits). */
export function newSquadCode(): string {
  const c = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

const ERRORS: Record<string, string> = {
  unknown: "This PC isn't activated, so it can't join a squad.",
  code: "That squad code isn't valid.",
  full: "That squad is full (10 PCs).",
  "too big": "Too much to share; untrack a few quests.",
  mode: "Unknown game mode.",
};

export class Squad {
  private timer: NodeJS.Timeout | null = null;
  private soon: NodeJS.Timeout | null = null;
  private view: SquadView | null = null;
  private busy: Promise<SquadView | null> | null = null;

  constructor(
    private opts: {
      code: () => string | null;
      name: () => string;
      mode: () => GameMode;
      progress: () => Progress;
      onChange: () => void;
    },
  ) {}

  start() {
    this.stop();
    this.timer = setInterval(() => void this.sync(), SYNC_MS);
    void this.sync();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.soon) clearTimeout(this.soon);
    this.timer = this.soon = null;
  }

  /** Something you need changed (quest tracked, step ticked, hideout level): share it shortly. */
  changed() {
    if (!this.opts.code() || this.soon) return;
    this.soon = setTimeout(() => {
      this.soon = null;
      void this.sync();
    }, SOON_MS);
  }

  /** The squad as last synced, for the current code; null when you're not in a squad. */
  current(): SquadView | null {
    const code = this.opts.code();
    return code && this.view?.code === code ? this.view : null;
  }

  /** Leaves the squad on the server (the code was cleared in Settings). */
  async leave() {
    this.view = null;
    await this.call(null, this.opts.mode(), null).catch(() => undefined);
    this.opts.onChange();
  }

  sync(): Promise<SquadView | null> {
    if (!this.busy) this.busy = this.doSync().finally(() => (this.busy = null));
    return this.busy;
  }

  private async doSync(): Promise<SquadView | null> {
    const code = this.opts.code();
    if (!code) return null;
    const mode = this.opts.mode();
    let needs: SquadNeeds;
    try {
      const [tasks, stations] = await Promise.all([getTasks(mode), getHideout(mode)]);
      needs = buildNeeds(this.opts.progress().mode(mode), tasks.value ?? [], stations.value ?? []);
    } catch (err) {
      needs = { quests: [], items: [] };
      console.warn("Squad: couldn't build needs:", err);
    }
    let view: SquadView;
    try {
      const r = await this.call(code, mode, needs);
      view = r.error
        ? { code, members: this.view?.code === code ? this.view.members : [], error: ERRORS[r.error] ?? r.error }
        : { code, members: (r.members ?? []).map(cleanMember), error: null };
    } catch (err) {
      view = { code, members: this.view?.code === code ? this.view.members : [], error: "Couldn't reach the squad server." };
      console.warn("Squad sync:", err);
    }
    const changed = JSON.stringify(view) !== JSON.stringify(this.view);
    this.view = view;
    if (changed) this.opts.onChange();
    return view;
  }

  private async call(code: string | null, mode: GameMode, needs: SquadNeeds | null): Promise<{ members?: unknown[]; error?: string }> {
    const res = await net.fetch(`${SUPABASE_URL}/rest/v1/rpc/squad_sync`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p_machine: machineId(), p_squad: code ?? "", p_mode: mode, p_name: this.opts.name() || "Squadmate", p_needs: needs }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`squad_sync answered ${res.status}`);
    return (await res.json()) as { members?: unknown[]; error?: string };
  }
}

/** Squadmates' rows come from other PCs: keep only the expected shape and sizes. */
function cleanMember(raw: unknown): SquadView["members"][number] {
  const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const needs = m.needs && typeof m.needs === "object" ? m.needs : {};
  return {
    name: str(m.name, 24) || "Squadmate",
    updatedAt: str(m.updatedAt, 40),
    needs: {
      quests: (Array.isArray(needs.quests) ? needs.quests : []).slice(0, 40).map((q: unknown) => str(q, 80)).filter(Boolean),
      items: (Array.isArray(needs.items) ? needs.items : []).slice(0, 150).flatMap((i: any) =>
        i && typeof i === "object" && typeof i.id === "string"
          ? [{ id: str(i.id, 40), name: str(i.name, 80), count: Math.max(1, Math.min(999, Number(i.count) || 1)), fir: i.fir === true, for: str(i.for, 80) }]
          : [],
      ),
    },
  };
}
