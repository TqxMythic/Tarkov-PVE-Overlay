// PVE price lookups from tarkov.dev's public JSON data (no key needed).
// This is public web data only: nothing here touches the game process, its memory or its files.
import type { AmmoChart, AmmoRow, AmmoStats, BarterOffer, GameMode, PriceItem, PriceSearchResult } from "../shared/types";
import { fleaFee, searchItems, type CompactBarter, type IndexedItem, type ItemIndex } from "./jsonData";
import { buyCost, getAmmo, getBarters, getGame, getHideout, getItems, getTasks, sellValue, type AmmoInfo, type TaskInfo } from "./tarkovData";
import { keepFlag, type KeepContext, type SquadNeedList } from "./keep";

const CACHE_MS = 5 * 60 * 1000;

interface RawItem {
  id: string;
  name: string;
  shortName: string;
  width: number;
  height: number;
  iconLink: string | null;
  avg24hPrice: number | null;
  lastLowPrice: number | null;
  /** What the game thinks the item is worth; the flea fee is worked out from it. */
  basePrice?: number | null;
  updated: string | null;
  sellFor: { priceRUB: number | null; vendor: { name: string; normalizedName: string } }[] | null;
  usedInTasks: { name: string }[] | null;
  properties?: {
    caliber?: string | null;
    damage?: number;
    penetrationPower?: number;
    armorDamage?: number;
    fragmentationChance?: number;
    projectileCount?: number | null;
    initialSpeed?: number | null;
    tracer?: boolean;
  } | null;
  bartersFor?: RawBarter[] | null;
  bartersUsing?: RawBarter[] | null;
}

type BarterItem = {
  id: string;
  shortName?: string;
  avg24hPrice?: number | null;
  lastLowPrice?: number | null;
  buyFor?: { priceRUB: number | null }[] | null;
  sellFor?: { priceRUB: number | null }[] | null;
};
interface RawBarter {
  level: number;
  trader: { name: string } | null;
  taskUnlock: { name: string } | null;
  requiredItems: ({ count: number; item: BarterItem | null } | null)[];
  rewardItems: ({ count: number; item: BarterItem | null } | null)[];
}

/** Recent searches (each typed prefix is one); the oldest go once there are more than this. */
const CACHE_MAX = 100;
const cache = new Map<string, PriceSearchResult>();

/** Price search, plus the keep-or-sell flag for each item when `ctx` is given. */
export async function searchPrices(query: string, gameMode: GameMode, demo = false, ctx?: KeepContext, squad: SquadNeedList = []): Promise<PriceSearchResult> {
  const res = await searchPricesRaw(query, gameMode, demo);
  if (!ctx || demo || !res.items.length) return res;
  const [tasks, stations] = await Promise.all([getTasks(gameMode), getHideout(gameMode)]);
  return { ...res, items: res.items.map((i) => ({ ...i, keep: keepFlag(i.id, tasks.value ?? [], stations.value ?? [], ctx, squad) })) };
}

async function searchPricesRaw(query: string, gameMode: GameMode, demo = false): Promise<PriceSearchResult> {
  const q = query.trim();
  if (q.length < 2) return { query: q, items: [], fetchedAt: Date.now() };
  if (demo) return { query: q, items: demoItems(q), fetchedAt: Date.now() };

  const key = `${gameMode}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.fetchedAt < CACHE_MS) return hit;

  try {
    const index = await getItems(gameMode);
    if (!index.value) throw new Error(index.error ?? "tarkov.dev data unavailable");
    const [barters, tasks, game] = await Promise.all([getBarters(gameMode), getTasks(gameMode), getGame(gameMode)]);
    const rates = game.value?.flea ?? null;
    const items = searchItems(index.value, q, 6).map((it) => toPriceItem(withExtras(it, index.value!, barters.value ?? [], tasks.value ?? []), rates));
    if (items.some((i) => i.ammo)) {
      const ammo = await getAmmo(gameMode);
      for (const i of items) if (i.ammo) i.ammo.sameCaliber = sameCaliber(ammo.value ?? [], i.ammo.caliber, i.id);
    }
    const result: PriceSearchResult = { query: q, items, fetchedAt: Date.now() };
    cache.delete(key);
    cache.set(key, result);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    return result;
  } catch (err) {
    return { query: q, items: hit?.items ?? [], fetchedAt: hit?.fetchedAt ?? Date.now(), error: String(err instanceof Error ? err.message : err) };
  }
}

/** Adds the quests that need the item and its trader barters, joined by id. */
export function withExtras(it: IndexedItem, items: ItemIndex, barters: CompactBarter[], tasks: TaskInfo[]): RawItem {
  const taskName = new Map(tasks.map((t) => [t.id, t.name]));
  const usedInTasks = tasks
    .filter((t) => t.objectives.some((o) => (o.type === "giveItem" || o.type === "findItem") && (o.items?.length ?? 0) <= 10 && o.items?.some((i) => i.id === it.id)))
    .map((t) => ({ name: t.name }));
  const ref = (r: { id: string; count: number }) => {
    const i = items[r.id];
    return { count: r.count, item: i ? { id: i.id, shortName: i.shortName, avg24hPrice: i.avg24hPrice, lastLowPrice: i.lastLowPrice, buyFor: i.buyFor, sellFor: i.sellFor } : null };
  };
  const toRaw = (b: CompactBarter): RawBarter => ({
    level: b.level,
    trader: { name: b.trader },
    taskUnlock: b.taskUnlock ? { name: taskName.get(b.taskUnlock) ?? "a quest" } : null,
    requiredItems: b.required.map(ref),
    rewardItems: [ref(b.offered)],
  });
  return {
    ...it,
    usedInTasks,
    bartersFor: barters.filter((b) => b.offered.id === it.id).map(toRaw),
    bartersUsing: barters.filter((b) => b.required.some((r) => r.id === it.id)).map(toRaw),
  };
}

export function toPriceItem(raw: RawItem, rates: { offerRate: number; requirementRate: number } | null = null): PriceItem {
  const fleaPrice = raw.avg24hPrice || raw.lastLowPrice || null;
  const fee = rates ? fleaFee(raw.basePrice, fleaPrice, rates) : null;
  // What you'd actually get listing it on the flea.
  const fleaNet = fleaPrice != null ? fleaPrice - (fee ?? 0) : null;
  const traders = (raw.sellFor ?? []).filter((s) => s.vendor.normalizedName !== "flea-market" && s.priceRUB);
  const best = traders.sort((a, b) => (b.priceRUB ?? 0) - (a.priceRUB ?? 0))[0];
  const bestTrader = best ? { name: best.vendor.name, price: best.priceRUB as number } : null;
  const slots = Math.max(1, raw.width * raw.height);

  let bestPlace: PriceItem["bestPlace"] = null;
  let bestPlaceMargin: number | null = null;
  if (fleaNet != null && fleaNet > 0 && bestTrader) {
    bestPlace = fleaNet > bestTrader.price ? "flea" : "trader";
    bestPlaceMargin = Math.abs(fleaNet - bestTrader.price);
  } else if (bestTrader) bestPlace = "trader";
  else if (fleaPrice) bestPlace = "flea";

  return {
    id: raw.id,
    name: raw.name,
    shortName: raw.shortName,
    width: raw.width,
    height: raw.height,
    iconLink: raw.iconLink,
    fleaPrice,
    perSlot: fleaPrice ? Math.round(fleaPrice / slots) : null,
    bestTrader,
    fleaFee: fee,
    bestPlace,
    bestPlaceMargin,
    questNames: [...new Set((raw.usedInTasks ?? []).map((t) => t.name))],
    updated: raw.updated,
    ammo: toAmmo(raw),
    barters: toBarters(raw, fleaPrice),
  };
}

const CALIBERS: Record<string, string> = {
  Caliber556x45NATO: "5.56x45", Caliber545x39: "5.45x39", Caliber762x39: "7.62x39", Caliber762x51: "7.62x51",
  Caliber762x54R: "7.62x54R", Caliber762x35: ".300 BLK", Caliber9x19PARA: "9x19", Caliber9x18PM: "9x18", Caliber9x21: "9x21",
  Caliber9x33R: ".357", Caliber9x39: "9x39", Caliber366TKM: ".366 TKM", Caliber127x55: "12.7x55", Caliber762x25TT: "7.62x25 TT",
  Caliber46x30: "4.6x30", Caliber57x28: "5.7x28", Caliber1143x23ACP: ".45 ACP", Caliber12g: "12ga", Caliber20g: "20ga",
  Caliber23x75: "23x75", Caliber68x51: "6.8x51", Caliber86x70: ".338 LM", Caliber127x108: "12.7x108", Caliber40x46: "40x46",
  Caliber40mmRU: "40mm VOG", Caliber26x75: "26x75", Caliber30x29: "30x29", Caliber127x99: ".50 BMG", Caliber93x64: "9.3x64",
};
export function caliberName(c: string | null | undefined): string {
  if (!c) return "";
  return CALIBERS[c] ?? c.replace(/^Caliber/, "");
}

function toAmmo(raw: RawItem): AmmoStats | null {
  const p = raw.properties;
  if (!p || typeof p.penetrationPower !== "number" || typeof p.damage !== "number") return null;
  const pellets = Math.max(1, p.projectileCount ?? 1);
  return {
    caliber: caliberName(p.caliber),
    damage: p.damage,
    totalDamage: p.damage * pellets,
    pen: p.penetrationPower,
    armorDamage: p.armorDamage ?? 0,
    frag: Math.round((p.fragmentationChance ?? 0) * 100),
    speed: p.initialSpeed ? Math.round(p.initialSpeed) : null,
    tracer: !!p.tracer,
    goodVsClass: Math.max(0, Math.min(6, Math.floor(p.penetrationPower / 10))),
    sameCaliber: [],
  };
}

/** Rounds of the same caliber, best penetration first; always keeps the searched one in the list. */
export function sameCaliber(all: AmmoInfo[], caliber: string, selfId: string, limit = 7): AmmoStats["sameCaliber"] {
  const rows = all
    .filter((a) => a?.item && caliberName(a.caliber) === caliber)
    .map((a) => ({
      id: a.item.id,
      name: a.item.shortName || a.item.name,
      pen: a.penetrationPower,
      damage: a.damage * Math.max(1, a.projectileCount ?? 1),
      price: buyCost({ ...a.item, sellFor: null }),
    }))
    .sort((a, b) => b.pen - a.pen || b.damage - a.damage);
  const top = rows.slice(0, limit);
  const self = rows.find((r) => r.id === selfId);
  if (self && !top.includes(self)) top[top.length - 1] = self;
  return top;
}

const fmt = (list: RawBarter["requiredItems"]) =>
  list
    .filter((r): r is { count: number; item: BarterItem } => !!r?.item)
    .map((r) => `${r.count}× ${r.item.shortName ?? "?"}`)
    .join(" · ");

const sumPrices = (list: RawBarter["requiredItems"], price: (i: BarterItem) => number | null) => {
  let total = 0;
  for (const r of list) {
    if (!r?.item) continue;
    const v = price(r.item);
    if (v == null) return null;
    total += v * r.count;
  }
  return Math.round(total);
};

const asPriced = (i: BarterItem) => ({ ...i, name: i.shortName ?? "", avg24hPrice: i.avg24hPrice ?? null, lastLowPrice: i.lastLowPrice ?? null });

/** Barters that give this item (worth doing if the inputs cost less than the flea) and that take it. */
export function toBarters(raw: RawItem, fleaPrice: number | null): BarterOffer[] {
  const offer = (b: RawBarter, kind: BarterOffer["kind"]): BarterOffer => {
    const cost = sumPrices(b.requiredItems, (i) => buyCost(asPriced(i)));
    const value =
      kind === "get"
        ? fleaPrice != null
          ? Math.round(fleaPrice * (b.rewardItems.find((r) => r?.item?.id === raw.id)?.count ?? 1))
          : null
        : sumPrices(b.rewardItems, (i) => sellValue(asPriced(i)));
    return { kind, trader: b.trader?.name ?? "Trader", level: b.level, unlock: b.taskUnlock?.name ?? null, give: fmt(b.requiredItems), get: fmt(b.rewardItems), cost, value };
  };
  const gain = (o: BarterOffer) => (o.value != null && o.cost != null ? o.value - o.cost : -Infinity);
  const byGain = (a: BarterOffer, b: BarterOffer) => gain(b) - gain(a) || a.level - b.level;
  const gets = (raw.bartersFor ?? []).filter(Boolean).map((b) => offer(b, "get")).sort(byGain).slice(0, 3);
  const uses = (raw.bartersUsing ?? []).filter(Boolean).map((b) => offer(b, "use")).sort(byGain).slice(0, 3);
  return [...gets, ...uses];
}

/** Sample data for `npm run demo`, so the layout can be checked without a network. */
function demoItems(q: string): PriceItem[] {
  const sample: RawItem[] = [
    { id: "demo1", name: "Graphics card", shortName: "GPU", width: 2, height: 1, iconLink: null, avg24hPrice: 412000, lastLowPrice: 405000, basePrice: 280000, updated: new Date().toISOString(),
      sellFor: [{ priceRUB: 268000, vendor: { name: "Therapist", normalizedName: "therapist" } }, { priceRUB: 412000, vendor: { name: "Flea Market", normalizedName: "flea-market" } }], usedInTasks: [] },
    { id: "demo2", name: "Gas analyzer", shortName: "GasAn", width: 1, height: 2, iconLink: null, avg24hPrice: 21300, lastLowPrice: 20000, updated: new Date().toISOString(),
      sellFor: [{ priceRUB: 12800, vendor: { name: "Therapist", normalizedName: "therapist" } }], usedInTasks: [{ name: "Gunsmith - Part 1" }, { name: "Sanitary Standards - Part 1" }] },
    { id: "demo4", name: "5.56x45mm M855A1", shortName: "M855A1", width: 1, height: 1, iconLink: null, avg24hPrice: 1150, lastLowPrice: 1100, updated: new Date().toISOString(),
      sellFor: [{ priceRUB: 160, vendor: { name: "Prapor", normalizedName: "prapor" } }], usedInTasks: [],
      properties: { caliber: "Caliber556x45NATO", damage: 49, penetrationPower: 44, armorDamage: 52, fragmentationChance: 0.3, projectileCount: 1, initialSpeed: 945, tracer: false },
      bartersFor: [{ level: 3, trader: { name: "Peacekeeper" }, taskUnlock: null,
        requiredItems: [{ count: 1, item: { id: "b1", shortName: "Wires", avg24hPrice: 9800, lastLowPrice: 9500, buyFor: [] } }],
        rewardItems: [{ count: 30, item: { id: "demo4", shortName: "M855A1" } }] }],
      bartersUsing: [] },
    { id: "demo3", name: "Power bank", shortName: "PBank", width: 1, height: 2, iconLink: null, avg24hPrice: 38900, lastLowPrice: 36000, updated: new Date().toISOString(),
      sellFor: [{ priceRUB: 41000, vendor: { name: "Mechanic", normalizedName: "mechanic" } }], usedInTasks: [{ name: "Your Car Needs a Service" }] },
  ];
  const ql = q.toLowerCase();
  const matches = sample.filter((s) => s.name.toLowerCase().includes(ql) || s.shortName.toLowerCase().includes(ql));
  const items = (matches.length ? matches : sample).map((r) => toPriceItem(r, { offerRate: 0.05, requirementRate: 0.05 }));
  const demoAmmo = [["M995", 53, 42, 1650], ["M855A1", 44, 49, 1150], ["M856A1", 37, 52, 520], ["M855", 31, 54, 380], ["Warmageddon", 3, 88, 960]].map(
    ([shortName, pen, damage, price]) =>
      ({ caliber: "Caliber556x45NATO", damage, penetrationPower: pen, armorDamage: 50, projectileCount: 1,
         item: { id: shortName === "M855A1" ? "demo4" : String(shortName), name: String(shortName), shortName, avg24hPrice: price, lastLowPrice: price, buyFor: [] } }) as AmmoInfo,
  );
  for (const i of items) if (i.ammo) i.ammo.sameCaliber = sameCaliber(demoAmmo, i.ammo.caliber, i.id);
  return items;
}

/** Every round for the ammo chart, best penetration first within each caliber. */
export function toAmmoRows(all: AmmoInfo[]): AmmoRow[] {
  return all
    .filter((a) => a?.item && a.caliber)
    .map((a) => ({
      id: a.item.id,
      name: a.item.shortName || a.item.name,
      fullName: a.item.name,
      caliber: caliberName(a.caliber),
      damage: a.damage,
      pellets: Math.max(1, a.projectileCount ?? 1),
      pen: a.penetrationPower,
      armorDamage: a.armorDamage,
      frag: Math.round((a.fragmentationChance ?? 0) * 100),
      speed: a.initialSpeed ? Math.round(a.initialSpeed) : null,
      tracer: !!a.tracer,
      price: buyCost({ ...a.item, sellFor: null }),
    }))
    .sort((x, y) => x.caliber.localeCompare(y.caliber) || y.pen - x.pen || y.damage - x.damage);
}

export async function buildAmmoChart(mode: GameMode, demo = false): Promise<AmmoChart> {
  if (demo) {
    const rows = [["M995", 53, 42], ["M855A1", 44, 49], ["M856A1", 37, 52], ["M855", 31, 54], ["Warmageddon", 3, 88]].map(
      ([n, pen, dmg]) => ({ caliber: "Caliber556x45NATO", damage: dmg, penetrationPower: pen, armorDamage: 50, projectileCount: 1, fragmentationChance: 0.2, initialSpeed: 900,
        item: { id: String(n), name: String(n), shortName: String(n), avg24hPrice: 1000, lastLowPrice: 1000, buyFor: [] } }) as AmmoInfo,
    );
    return { mode, rounds: toAmmoRows(rows), error: null };
  }
  const res = await getAmmo(mode);
  return { mode, rounds: toAmmoRows(res.value ?? []), error: res.error };
}
