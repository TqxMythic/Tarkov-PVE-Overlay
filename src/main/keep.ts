// "Keep or sell" for the price check: is this item still needed for a tracked quest, the hideout
// or Kappa, going by what this PC knows (quest log status, ticked steps, hideout levels)?
// No Electron imports, so the tests can use it.
import type { KeepFlag, SquadNeeds } from "../shared/types";
import type { StationInfo, TaskInfo } from "./tarkovData";

export interface KeepContext {
  /** Tracked quest ids. */
  tracked: string[];
  /** Quest id → status from the logs ("started", "success", "fail", …). */
  quests: Record<string, string>;
  /** Ticked-off step (objective) ids. */
  doneSteps: string[];
  /** Station id → level built (missing = 0). */
  hideout: Record<string, number>;
}

const FINISHED = new Set(["finished", "failed", "success", "fail"]);

/** What squadmates still need (Settings → Squad). */
export type SquadNeedList = { name: string; needs: SquadNeeds }[];

export function keepFlag(itemId: string, tasks: TaskInfo[], stations: StationInfo[], ctx: KeepContext, squad: SquadNeedList = []): KeepFlag {
  const reasons: KeepFlag["reasons"] = [];
  const tracked = new Set(ctx.tracked);
  const done = new Set(ctx.doneSteps);
  for (const t of tasks) {
    if (FINISHED.has(String(ctx.quests[t.id] ?? "").toLowerCase())) continue;
    for (const o of t.objectives) {
      if (o.type !== "giveItem" && o.type !== "findItem") continue;
      if (!o.items?.some((i) => i.id === itemId) || (o.items?.length ?? 0) > 10) continue;
      if (o.id && done.has(o.id)) continue;
      const kind = tracked.has(t.id) ? "tracked" : t.kappaRequired ? "kappa" : "quest";
      reasons.push({ kind, text: t.name, count: o.count ?? 1, fir: !!o.foundInRaid });
      break;
    }
  }
  for (const st of stations) {
    const have = ctx.hideout[st.id] ?? 0;
    for (const l of st.levels) {
      if (l.level <= have) continue;
      const r = l.itemRequirements.find((r) => r.item?.id === itemId);
      if (r) reasons.push({ kind: "hideout", text: `${st.name} ${l.level}`, count: r.count, fir: false });
    }
  }
  for (const m of squad) {
    for (const n of m.needs.items ?? []) {
      if (n.id === itemId) reasons.push({ kind: "squad", text: `${m.name}: ${n.for}`, count: n.count, fir: n.fir });
    }
  }
  const order = { tracked: 0, hideout: 1, squad: 2, kappa: 3, quest: 4 } as const;
  reasons.sort((a, b) => order[a.kind] - order[b.kind]);
  const verdict = reasons.some((r) => r.kind !== "quest") ? "keep" : reasons.length ? "maybe" : "sell";
  return { verdict, reasons, total: reasons.filter((r) => r.kind !== "quest").reduce((n, r) => n + r.count, 0) };
}
