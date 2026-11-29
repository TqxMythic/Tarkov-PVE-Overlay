// Builds the quest list for the quest picker and the tracked-quests panel: tarkov.dev's quest
// steps, plus what the game logs said (started / finished) and what you picked to track or ticked.
import type { GameMode, QuestInfo, QuestsData, QuestStep } from "../shared/types";
import type { Progress } from "./progress";
import { getTasks, type TaskInfo } from "./tarkovData";

/** tarkov.dev has separate map entries for some variants; the overlay keys them by the base map. */
const MAP_ALIAS: Record<string, string> = {
  "night-factory": "factory",
  "ground-zero-21": "ground-zero",
  "ground-zero-tutorial": "ground-zero",
};
const mapKey = (m: { name: string; normalizedName?: string }) => {
  const k = m.normalizedName ?? m.name.toLowerCase().replace(/\s+/g, "-");
  return MAP_ALIAS[k] ?? k;
};
const uniq = <T>(a: T[]) => [...new Set(a)];

const MAX_SPOTS = 12;

/** Zone centres and quest-item spawn points, without near-duplicates (within 3 m). */
function spotsOf(o: TaskInfo["objectives"][number]): QuestStep["spots"] {
  const raw: QuestStep["spots"] = [];
  for (const z of o.zones ?? []) {
    if (z?.map && z.position) raw.push({ mapKey: mapKey({ name: z.map.normalizedName, normalizedName: z.map.normalizedName }), x: z.position.x, z: z.position.z });
  }
  for (const l of o.possibleLocations ?? []) {
    if (!l?.map) continue;
    for (const p of l.positions ?? []) if (p) raw.push({ mapKey: mapKey({ name: l.map.normalizedName, normalizedName: l.map.normalizedName }), x: p.x, z: p.z });
  }
  const out: QuestStep["spots"] = [];
  for (const s of raw) {
    if (!Number.isFinite(s.x) || !Number.isFinite(s.z)) continue;
    if (out.some((t) => t.mapKey === s.mapKey && Math.hypot(t.x - s.x, t.z - s.z) < 3)) continue;
    out.push({ ...s, x: Math.round(s.x * 10) / 10, z: Math.round(s.z * 10) / 10 });
    if (out.length >= MAX_SPOTS) break;
  }
  return out;
}

export function toQuest(t: TaskInfo, status: QuestInfo["status"], tracked: boolean, done: Set<string>, favorite = false): QuestInfo {
  const steps: QuestStep[] = t.objectives.map((o, i) => {
    const maps = (o.maps ?? []).filter(Boolean);
    const id = o.id || `${t.id}:${i}`;
    return {
      id,
      text: o.description || o.type,
      optional: !!o.optional,
      mapKeys: uniq(maps.map(mapKey)),
      mapNames: uniq(maps.map((m) => m.name)),
      keys: (o.requiredKeys ?? [])
        .map((alts) => uniq((alts ?? []).filter(Boolean).map((k) => k!.shortName)))
        .filter((alts) => alts.length > 0),
      fir: o.type === "giveItem" && !!o.foundInRaid,
      done: done.has(id),
      spots: spotsOf(o),
    };
  });
  const own = t.map ? [t.map] : [];
  const allMaps = [...own, ...t.objectives.flatMap((o) => o.maps ?? [])].filter(Boolean);
  return {
    id: t.id,
    name: t.name,
    trader: t.trader?.name ?? "",
    minLevel: t.minPlayerLevel ?? null,
    kappa: !!t.kappaRequired,
    wiki: t.wikiLink && t.wikiLink.startsWith("https://") ? t.wikiLink : null,
    maps: uniq(allMaps.map((m) => m.name)),
    mapKeys: uniq(allMaps.map(mapKey)),
    status,
    tracked,
    favorite,
    steps,
  };
}

export async function buildQuests(mode: GameMode, progress: Progress): Promise<QuestsData> {
  const p = progress.mode(mode);
  const res = await getTasks(mode);
  const tasks = res.value ?? [];
  const tracked = new Map(p.tracked.map((id, i) => [id, i]));
  const done = new Set(p.done);
  const favorites = new Set(p.favorites);
  const quests = tasks.map((t) => toQuest(t, p.quests[t.id]?.status ?? null, tracked.has(t.id), done, favorites.has(t.id)));
  const rank = (q: QuestInfo) => (q.tracked ? 0 : q.status === "started" ? 1 : q.status === null ? 2 : 3);
  quests.sort(
    (a, b) =>
      Number(b.favorite) - Number(a.favorite) ||
      rank(a) - rank(b) ||
      (a.tracked && b.tracked ? tracked.get(a.id)! - tracked.get(b.id)! : 0) ||
      a.name.localeCompare(b.name),
  );
  const known = new Set(tasks.map((t) => t.id));
  return { mode, quests, missing: p.tracked.filter((id) => !known.has(id)).length, error: res.error };
}
