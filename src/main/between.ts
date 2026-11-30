// Builds what the between-raid panels show from saved progress, the raid state and tarkov.dev data.
import type { BetweenData, GameMode, RaidState, SquadView } from "../shared/types";
import type { Progress } from "./progress";
import { buyCost, getCrafts, getGame, getHideout, getItemNames, getTasks, sellValue, type CraftInfo, type StationInfo } from "./tarkovData";

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export async function buildBetween(mode: GameMode, progress: Progress, raid: RaidState | null, squad: SquadView | null = null): Promise<BetweenData> {
  const p = progress.mode(mode);
  const today = startOfToday();
  const errors: string[] = [];

  // ---- Quests
  const tasksRes = await getTasks(mode);
  if (tasksRes.error) errors.push(tasksRes.error);
  const tasks = new Map((tasksRes.value ?? []).map((t) => [t.id, t]));
  const activeIds = Object.entries(p.quests)
    .filter(([, q]) => q.status === "started")
    .sort((a, b) => b[1].at - a[1].at);
  const active: BetweenData["quests"]["active"] = [];
  const keep = new Map<string, number>();
  let unknown = 0;
  for (const [id, q] of activeIds) {
    const t = tasks.get(id);
    if (!t) {
      unknown++;
      continue;
    }
    const maps = t.map ? [t.map.name] : [...new Set(t.objectives.flatMap((o) => o.maps.map((m) => m.name)))];
    active.push({ id, name: t.name, trader: t.trader?.name ?? "", maps, since: q.at, tracked: p.tracked.includes(id) });
    for (const o of t.objectives) {
      // Items you'll hand in that must be found in raid: don't sell these.
      if (o.type === "giveItem" && o.foundInRaid && !o.optional && o.items?.length) {
        const name = o.items[0].shortName || o.items[0].name;
        keep.set(name, (keep.get(name) ?? 0) + (o.count ?? 1));
      }
    }
  }
  const finishedToday = Object.values(p.quests).filter((q) => q.status === "finished" && q.at >= today).length;
  // Failed in the last week and not restarted since (a restart logs "started" again).
  const failed = Object.entries(p.quests)
    .filter(([, q]) => q.status === "failed" && q.at >= Date.now() - 7 * 86_400_000)
    .sort((a, b) => b[1].at - a[1].at)
    .flatMap(([id, q]) => {
      const t = tasks.get(id);
      return t ? [{ name: t.name, trader: t.trader?.name ?? "", at: q.at }] : [];
    });

  // ---- Flea sales today
  const salesToday = p.sales.filter((s) => s.at >= today);
  const expiredToday = p.expired.filter((s) => s.at >= today);
  const names = await getItemNames([...salesToday, ...expiredToday].map((s) => s.itemId));
  const nameOf = (id: string) => names[id] ?? "Unknown item";

  // ---- Crafts
  const craftsRes = await getCrafts(mode);
  if (craftsRes.error && !errors.includes(craftsRes.error)) errors.push(craftsRes.error);
  const levels = p.hideout;
  const hideoutSet = Object.keys(levels).length > 0;
  const crafts = bestCrafts(craftsRes.value ?? [], 5, hideoutSet ? levels : null);

  // ---- Hideout
  const hideoutRes = await getHideout(mode);
  if (hideoutRes.error && !errors.includes(hideoutRes.error)) errors.push(hideoutRes.error);
  const hideout = hideoutPlan(hideoutRes.value ?? [], levels);

  // ---- Traders and Goons (small, refreshed every 20 minutes)
  const game = (await getGame(mode)).value;
  const traders = (game?.traders ?? [])
    .filter((t) => t.resetTime && !Number.isNaN(Date.parse(t.resetTime)))
    .map((t) => ({ name: t.name, resetAt: t.resetTime! }))
    .sort((a, b) => Date.parse(a.resetAt) - Date.parse(b.resetAt));
  const goons = (game?.goons ?? []).slice(0, 5).map((g) => ({ mapName: g.mapName, at: g.at }));
  const patch = recentPatch(game?.patch);

  return {
    mode,
    quests: { active, unknown, keep: [...keep].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), finishedToday },
    sales: {
      today: salesToday.map((s) => ({ name: nameOf(s.itemId), count: s.count, roubles: s.roubles, at: s.at })).reverse(),
      expiredToday: expiredToday.map((s) => ({ name: nameOf(s.itemId), count: s.count })).reverse(),
      total: salesToday.reduce((sum, s) => sum + s.roubles, 0),
    },
    crafts,
    craftsFiltered: hideoutSet,
    hideout: { ...hideout, set: hideoutSet },
    lastRaid:
      raid && raid.mapName && (raid.phase === "ended" || raid.endedAt)
        ? {
            mapName: raid.mapName,
            queueSeconds: raid.queueSeconds,
            loadSeconds: raid.loadSeconds,
            raidSeconds: raid.startedAt && raid.endedAt ? Math.round((raid.endedAt - raid.startedAt) / 1000) : null,
            endedAt: raid.endedAt,
          }
        : null,
    failed,
    traders,
    goons,
    scavReadyAt: p.scavReadyAt && p.scavReadyAt > Date.now() ? p.scavReadyAt : null,
    squad,
    patch,
    error: errors.length ? errors[0] : null,
  };
}

/** The game patch to mention in the panels: one BSG posted in the last 2 days, else null. */
export function recentPatch(p: { title: string; at: number } | null | undefined, now = Date.now()): BetweenData["patch"] {
  if (!p || typeof p.title !== "string" || !Number.isFinite(p.at)) return null;
  return now - p.at >= 0 && now - p.at < 2 * 86400_000 ? { title: p.title, at: p.at } : null;
}

/** Profit per hour: rewards at their best sell price minus inputs at their cheapest buy price. Tools aren't used up. */
export function bestCrafts(crafts: CraftInfo[], limit = 5, levels: Record<string, number> | null = null): BetweenData["crafts"] {
  const out: BetweenData["crafts"] = [];
  for (const c of crafts) {
    if (!c.duration || !c.rewardItems.length) continue;
    // With your station levels set, skip crafts your hideout can't run yet.
    if (levels && c.station.id && (levels[c.station.id] ?? 0) < c.level) continue;
    let value = 0;
    let cost = 0;
    let ok = true;
    for (const r of c.rewardItems) {
      const v = sellValue(r.item);
      if (v == null) ok = false;
      else value += v * r.count;
    }
    for (const r of c.requiredItems) {
      if (r.attributes?.some((a) => a.type === "tool")) continue;
      const v = buyCost(r.item);
      if (v == null) ok = false;
      else cost += v * r.count;
    }
    if (!ok) continue;
    const hours = c.duration / 3600;
    const profit = value - cost;
    const reward = c.rewardItems[0];
    out.push({
      name: `${reward.item.name}${reward.count > 1 ? ` ×${reward.count}` : ""}`,
      station: `${c.station.name} ${c.level}`,
      profit: Math.round(profit),
      perHour: Math.round(profit / hours),
      hours: Math.round(hours * 10) / 10,
    });
  }
  return out.filter((c) => c.perHour > 0).sort((a, b) => b.perHour - a.perHour).slice(0, limit);
}

/**
 * What to build next: the next level of each station whose station prerequisites your levels meet,
 * the ones still waiting on another station, and every item the buildable ones need, added up.
 */
const CURRENCY: Record<string, string> = {
  "5449016a4bdc2d6f028b456f": "₽",
  "5696686a4bdc2da3298b456a": "$",
  "569668774bdc2da2298b4568": "€",
};
const CURRENCY_NAMES: Record<string, string> = { Roubles: "₽", Dollars: "$", Euros: "€" };

export function hideoutPlan(stations: StationInfo[], levels: Record<string, number>): Omit<BetweenData["hideout"], "set"> {
  const next: BetweenData["hideout"]["next"] = [];
  const blocked: BetweenData["hideout"]["blocked"] = [];
  const totals = new Map<string, number>();
  let maxed = 0;
  for (const st of stations) {
    const have = levels[st.id] ?? 0;
    const lvl = st.levels.find((l) => l.level === have + 1);
    if (!lvl) {
      if (st.levels.length) maxed++;
      continue;
    }
    const needs = lvl.stationLevelRequirements
      .filter((r) => r.station && (levels[r.station.id] ?? 0) < r.level)
      .map((r) => `${r.station!.name} ${r.level}`);
    if (needs.length) {
      blocked.push({ station: st.name, level: lvl.level, needs });
      continue;
    }
    const reqs = lvl.itemRequirements.filter((r) => r.item);
    const sign = (r: (typeof reqs)[number]) => CURRENCY[r.item!.id] ?? CURRENCY_NAMES[r.item!.name];
    // Money is shown on its own, not added to the items to keep.
    const money = reqs.filter(sign).map((r) => `${sign(r)} ${r.count.toLocaleString("en-US")}`);
    const items = reqs.filter((r) => !sign(r)).map((r) => ({ name: r.item!.shortName || r.item!.name, count: r.count }));
    for (const it of items) totals.set(it.name, (totals.get(it.name) ?? 0) + it.count);
    next.push({
      station: st.name,
      level: lvl.level,
      items,
      money,
      traders: lvl.traderRequirements
        .filter((r) => r.trader && r.value)
        .map((r) => `${r.trader!.name} ${r.requirementType === "playerLevel" ? "lvl" : "LL"}${r.value}`),
      skills: lvl.skillRequirements.map((r) => `${r.name} ${r.level}`),
      hours: Math.round((lvl.constructionTime / 3600) * 10) / 10,
    });
  }
  // Cheapest-looking upgrades first: fewest different items to find.
  next.sort((a, b) => a.items.length - b.items.length || a.station.localeCompare(b.station));
  const items = [...totals].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { next, blocked, items, maxed };
}
