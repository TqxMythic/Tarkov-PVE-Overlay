// What this PC still needs, as shared with the squad: items for tracked quests (steps not ticked)
// and the next level of each hideout station. No Electron imports, so the tests can use it.
import type { SquadNeeds } from "../shared/types";
import type { StationInfo, TaskInfo } from "./tarkovData";

export interface NeedsProgress {
  quests: Record<string, { status: string }>;
  tracked: string[];
  done: string[];
  hideout: Record<string, number>;
}

const MAX_QUESTS = 40;
const MAX_ITEMS = 150;
const MONEY = new Set(["5449016a4bdc2d6f028b456f", "5696686a4bdc2da3298b456a", "569668774bdc2da2298b4568"]);

export function buildNeeds(p: NeedsProgress, tasks: TaskInfo[], stations: StationInfo[]): SquadNeeds {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const done = new Set(p.done);
  const quests: string[] = [];
  const items: SquadNeeds["items"] = [];
  const add = (id: string, name: string, count: number, fir: boolean, forWhat: string) => {
    if (items.length < MAX_ITEMS) items.push({ id, name, count: Math.max(1, count), fir, for: forWhat });
  };

  for (const id of p.tracked) {
    const t = byId.get(id);
    const status = p.quests[id]?.status;
    if (!t || status === "finished" || status === "failed") continue;
    if (quests.length >= MAX_QUESTS) break;
    quests.push(t.name);
    for (const o of t.objectives) {
      if (o.type !== "giveItem" && o.type !== "findItem") continue;
      if (o.id && done.has(o.id)) continue;
      // "Hand over any weapon" style steps list dozens of items: not useful to a squadmate.
      if (!o.items?.length || o.items.length > 10) continue;
      add(o.items[0].id, o.items[0].name, o.count ?? 1, !!o.foundInRaid, t.name);
    }
  }

  // Only once you've entered your hideout levels (Settings → Hideout); otherwise every station's
  // level 1 would be shared.
  if (Object.keys(p.hideout).length) {
    for (const st of stations) {
      const have = p.hideout[st.id] ?? 0;
      const next = st.levels.find((l) => l.level === have + 1);
      if (!next) continue;
      for (const r of next.itemRequirements) {
        if (r.item && !MONEY.has(r.item.id)) add(r.item.id, r.item.name, r.count, false, `${st.name} ${next.level}`);
      }
    }
  }
  return { quests, items };
}
