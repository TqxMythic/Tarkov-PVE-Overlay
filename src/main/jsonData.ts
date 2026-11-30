// Turns tarkov.dev's static JSON files (https://json.tarkov.dev/<mode>/<file>) into the shapes the
// overlay uses. Those files reference everything by id and keep names in separate "<file>_en"
// translation files, so each builder joins them here. No Electron imports, so tests can run it.
import type { BossSpawn, Extract, MineField } from "../shared/types";

/** A loot container spot, before names are looked up. */
export interface RawLoot { kind: "safe" | "pc" | "stash" | "med" | "weapon"; name: string; x: number; z: number }
/** A locked door/container: the key item id opens it. */
export interface RawLock { keyId: string; lockType: string; x: number; z: number }
import type { AmmoInfo, CraftInfo, StationInfo, TaskInfo } from "./tarkovData";

type Dict<T = any> = Record<string, T>;
/** A "<file>_en" translation table: key → English text. */
export type Lang = Dict<string>;

const list = <T = any>(v: unknown): T[] => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v as Dict) : []);

/** Translated text for a key; unknown keys come back as they are (some fields are already plain text). */
export const tr = (en: Lang | undefined, key: unknown): string => (typeof key === "string" ? en?.[key] ?? key : "");

const FLEA = { name: "Flea Market", normalizedName: "flea-market" };

export interface Vendor {
  name: string;
  normalizedName: string;
}
export interface IndexedItem {
  id: string;
  name: string;
  shortName: string;
  normalizedName: string;
  width: number;
  height: number;
  iconLink: string | null;
  avg24hPrice: number | null;
  lastLowPrice: number | null;
  updated: string | null;
  /** The game's own base value, used for the flea listing fee (missing in data saved before 0.3.0). */
  basePrice?: number | null;
  types: string[];
  sellFor: { priceRUB: number | null; vendor: Vendor }[];
  buyFor: { priceRUB: number | null; vendor: Vendor }[];
  properties: {
    caliber: string | null;
    damage: number;
    penetrationPower: number;
    armorDamage: number;
    fragmentationChance: number;
    projectileCount: number | null;
    initialSpeed: number | null;
    tracer: boolean;
  } | null;
}
export type ItemIndex = Dict<IndexedItem>;

/** trader id → name, from traders + traders_en. */
export function buildTraders(traders: Dict | undefined, en: Lang | undefined): Dict<Vendor> {
  const out: Dict<Vendor> = {};
  for (const t of list(traders)) if (t?.id) out[t.id] = { name: tr(en, t.name), normalizedName: t.normalizedName ?? "" };
  return out;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Every item with names, size, flea and trader prices, and ammo stats. */
export function buildItems(items: Dict | undefined, en: Lang | undefined, traders: Dict<Vendor>): ItemIndex {
  const out: ItemIndex = {};
  for (const it of list(items)) {
    if (!it?.id) continue;
    const vendor = (id: unknown): Vendor => traders[String(id)] ?? { name: "Trader", normalizedName: "" };
    const avg = num(it.avg24hPrice);
    const low = num(it.lastLowPrice);
    const sellFor: IndexedItem["sellFor"] = list(it.sellToTrader)
      .filter((s) => num(s?.priceRUB))
      .map((s) => ({ priceRUB: s.priceRUB, vendor: vendor(s.trader) }));
    const buyFor: IndexedItem["buyFor"] = list(it.buyFromTrader)
      .filter((s) => num(s?.priceRUB))
      .map((s) => ({ priceRUB: s.priceRUB, vendor: vendor(s.trader) }));
    if (avg || low) {
      sellFor.push({ priceRUB: avg ?? low, vendor: FLEA });
      buyFor.push({ priceRUB: low ?? avg, vendor: FLEA });
    }
    const p = it.properties;
    const ammo =
      p && p.propertiesType === "ItemPropertiesAmmo" && typeof p.damage === "number" && typeof p.penetrationPower === "number"
        ? {
            caliber: p.caliber ?? null,
            damage: p.damage,
            penetrationPower: p.penetrationPower,
            armorDamage: p.armorDamage ?? 0,
            fragmentationChance: p.fragmentationChance ?? 0,
            projectileCount: p.projectileCount ?? 1,
            initialSpeed: p.initialSpeed ?? null,
            tracer: !!p.tracer,
          }
        : null;
    out[it.id] = {
      id: it.id,
      name: tr(en, it.name),
      shortName: tr(en, it.shortName),
      normalizedName: it.normalizedName ?? "",
      width: it.width || 1,
      height: it.height || 1,
      iconLink: typeof it.iconLink === "string" ? it.iconLink : null,
      avg24hPrice: avg,
      lastLowPrice: low,
      updated: it.updated ?? null,
      basePrice: num(it.basePrice),
      types: list<string>(it.types),
      sellFor,
      buyFor,
      properties: ammo,
    };
  }
  return out;
}

export interface MapMeta {
  /** map id → names. */
  maps: Dict<{ name: string; normalizedName: string }>;
  /** normalizedName → extracts. */
  extracts: Dict<Extract[]>;
  /** normalizedName → places bosses can spawn (missing in data saved before 0.1.7). */
  bosses?: Dict<BossSpawn[]>;
  /** normalizedName → minefields (missing in data saved before 0.2.0). */
  mines?: Dict<MineField[]>;
  /** normalizedName → scav sniper areas (missing in data saved before 0.2.1). */
  snipers?: Dict<MineField[]>;
  /** normalizedName → loot containers worth checking (missing before 0.2.4). */
  loot?: Dict<RawLoot[]>;
  /** normalizedName → locked doors and the key ids that open them (missing before 0.2.4). */
  locks?: Dict<RawLock[]>;
}

const LOOT_KIND: Dict<RawLoot["kind"]> = {
  safe: "safe", "bank-safe": "safe", "pc-block": "pc", "buried-barrel-cache": "stash", "ground-cache": "stash",
  "shturmans-stash": "stash", medcase: "med", "weapon-box": "weapon",
};

/** Safes, PCs, stashes, medcases and weapon boxes on a map (tarkov.dev's loot container spots). */
export function buildLoot(m: any, containers: Dict | undefined, en: Lang | undefined): RawLoot[] {
  const types: Dict<{ kind: RawLoot["kind"]; name: string }> = {};
  for (const c of list(containers)) {
    const kind = LOOT_KIND[c?.normalizedName];
    if (c?.id && kind) types[c.id] = { kind, name: tr(en, c.name) };
  }
  const out: RawLoot[] = [];
  const seen = new Set<string>();
  for (const l of list(m?.lootContainers)) {
    const t = types[l?.lootContainer];
    const p = l?.position;
    if (!t || !p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const key = `${t.kind}|${r1(p.x)}|${r1(p.z)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: t.kind, name: t.name, x: r1(p.x), z: r1(p.z) });
  }
  return out;
}

/** Locked doors and containers on a map, with the key that opens each. */
export function buildLocks(m: any): RawLock[] {
  return list(m?.locks)
    .filter((l) => typeof l?.key === "string" && l.position && Number.isFinite(l.position.x) && Number.isFinite(l.position.z))
    .map((l) => ({ keyId: l.key, lockType: String(l.lockType ?? "door"), x: r1(l.position.x), z: r1(l.position.z) }));
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Minefield outlines on a map (tarkov.dev's hazards of type "minefield"). */
export const buildMines = (m: any) => buildHazards(m, "minefield");
/** Areas covered by scav snipers (hazards of type "sniper"). */
export const buildSnipers = (m: any) => buildHazards(m, "sniper");

function buildHazards(m: any, type: string): MineField[] {
  const out: MineField[] = [];
  const seen = new Set<string>();
  for (const h of list(m?.hazards)) {
    if (h?.hazardType !== type) continue;
    const outline = list(h.outline)
      .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z))
      .map((p) => [r1(p.x), r1(p.z)] as [number, number]);
    if (outline.length < 3) continue;
    const key = outline.map((p) => p.join(",")).join(";");
    if (seen.has(key)) continue;
    seen.add(key);
    const c = h.position && Number.isFinite(h.position.x) && Number.isFinite(h.position.z)
      ? [h.position.x, h.position.z]
      : [outline.reduce((a, p) => a + p[0], 0) / outline.length, outline.reduce((a, p) => a + p[1], 0) / outline.length];
    out.push({ x: r1(c[0]), z: r1(c[1]), outline });
  }
  return out;
}

// Bosses and boss-like spawns worth a marker; regular PMC/Rogue/raider spawns are left out.
const BOSS_MOB = /^(boss|infectedTagilla$|sectantPriest$)/;
/**
 * Groups spawn points that lie within 100 m of each other and returns each group's middle.
 * (One zone can hold spots on opposite sides of a map; averaging them all lands in between.)
 */
function spots(ps: any[]): { x: number; z: number }[] {
  const groups: { x: number; z: number; n: number }[] = [];
  for (const p of ps) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const g = groups.find((g) => Math.hypot(g.x - p.x, g.z - p.z) < 100);
    if (g) {
      g.x = (g.x * g.n + p.x) / (g.n + 1);
      g.z = (g.z * g.n + p.z) / (g.n + 1);
      g.n++;
    } else groups.push({ x: p.x, z: p.z, n: 1 });
  }
  return groups.map((g) => ({ x: Math.round(g.x * 10) / 10, z: Math.round(g.z * 10) / 10 }));
}

/** Where each boss can spawn on a map: the middle of each spawn zone, with the boss's spawn chance. */
export function buildBosses(m: any, en: Lang | undefined): BossSpawn[] {
  const out = new Map<string, BossSpawn>();
  for (const b of list(m?.bosses)) {
    if (typeof b?.mob !== "string" || !BOSS_MOB.test(b.mob)) continue;
    const chance = typeof b.spawnChance === "number" ? b.spawnChance : 0;
    if (chance <= 0) continue;
    for (const l of list(b.spawnLocations)) {
      const key = l?.spawnKey ?? l?.name;
      if (typeof key !== "string") continue;
      let at = spots(list(l.positions));
      if (!at.length) at = spots(list(m.spawns).filter((s) => s?.zoneName === key).map((s) => s.position));
      const name = tr(en, b.mob);
      at.forEach((p, i) => {
        const id = `${name}|${key}|${i}`;
        const prev = out.get(id);
        if (!prev || prev.chance < chance) out.set(id, { name, chance, zone: tr(en, l.name ?? key), x: p.x, z: p.z });
      });
    }
  }
  return [...out.values()];
}

/** `containers` is the lootContainers list from the same maps file (names of container types). */
export function buildMaps(maps: Dict | undefined, en: Lang | undefined, containers?: Dict): MapMeta {
  const out: MapMeta = { maps: {}, extracts: {}, bosses: {}, mines: {}, snipers: {}, loot: {}, locks: {} };
  for (const m of list(maps)) {
    if (!m?.id || !m.normalizedName) continue;
    out.maps[m.id] = { name: tr(en, m.name), normalizedName: m.normalizedName };
    out.extracts[m.normalizedName] = list(m.extracts)
      .filter((e) => e?.position && Number.isFinite(e.position.x) && Number.isFinite(e.position.z))
      .map((e) => ({ name: tr(en, e.name), faction: e.faction ?? "shared", x: e.position.x, z: e.position.z }));
    out.bosses![m.normalizedName] = buildBosses(m, en);
    out.mines![m.normalizedName] = buildMines(m);
    out.snipers![m.normalizedName] = buildSnipers(m);
    out.loot![m.normalizedName] = buildLoot(m, containers, en);
    out.locks![m.normalizedName] = buildLocks(m);
  }
  return out;
}

const itemRef = (items: ItemIndex, id: unknown) => {
  const it = items[String(id)];
  return it ? { id: it.id, name: it.name, shortName: it.shortName } : null;
};

/** Quests with readable steps, map names, key names and spots. */
export function buildTasks(tasks: Dict | undefined, en: Lang | undefined, items: ItemIndex, traders: Dict<Vendor>, maps: MapMeta["maps"]): TaskInfo[] {
  const mapOf = (id: unknown) => maps[String(id)] ?? null;
  const out: TaskInfo[] = [];
  for (const t of list(tasks)) {
    if (!t?.id) continue;
    out.push({
      id: t.id,
      name: tr(en, t.name),
      minPlayerLevel: t.minPlayerLevel ?? null,
      wikiLink: t.wikiLink ?? null,
      kappaRequired: !!t.kappaRequired,
      trader: traders[t.trader] ? { name: traders[t.trader].name } : null,
      map: t.map ? mapOf(t.map) : null,
      objectives: list(t.objectives).map((o) => ({
        id: o.id ?? null,
        type: o.type ?? "",
        description: tr(en, o.description),
        optional: !!o.optional,
        maps: list(o.maps).map(mapOf).filter((m): m is NonNullable<typeof m> => !!m),
        count: typeof o.count === "number" ? o.count : undefined,
        foundInRaid: !!o.foundInRaid,
        items: list(o.items ?? (o.item ? [o.item] : []))
          .map((id) => itemRef(items, typeof id === "string" ? id : id?.id))
          .filter((i): i is NonNullable<typeof i> => !!i),
        requiredKeys: list(o.requiredKeys).map((alts) =>
          list(alts).map((id) => {
            const k = items[String(typeof id === "string" ? id : id?.id)];
            return k ? { shortName: k.shortName || k.name } : null;
          }),
        ),
        zones: list(o.zones).map((z) => (z ? { map: mapOf(z.map), position: z.position ?? null } : null)),
        possibleLocations: list(o.possibleLocations).map((l) => (l ? { map: mapOf(l.map), positions: list(l.positions) } : null)),
      })),
    });
  }
  return out;
}

/** Hideout stations with every level's requirements. */
export function buildHideout(hideout: Dict | undefined, en: Lang | undefined, items: ItemIndex, traders: Dict<Vendor>): StationInfo[] {
  const stations = list(hideout).filter((s) => s?.id);
  const names: Dict<string> = Object.fromEntries(stations.map((s) => [s.id, tr(en, s.name)]));
  const skill = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2");
  return stations.map((s) => ({
    id: s.id,
    name: names[s.id],
    normalizedName: s.normalizedName ?? "",
    levels: list(s.levels).map((l) => ({
      id: typeof l.id === "string" ? l.id : undefined,
      level: l.level,
      constructionTime: l.constructionTime ?? 0,
      itemRequirements: list(l.itemRequirements).map((r) => ({ count: r.count ?? 1, item: itemRef(items, r.item) })),
      stationLevelRequirements: list(l.stationLevelRequirements).map((r) => ({
        level: r.level,
        station: names[r.station] ? { id: r.station, name: names[r.station] } : null,
      })),
      traderRequirements: list(l.traderRequirements).map((r) => ({
        value: typeof r.value === "number" ? r.value : null,
        requirementType: r.requirementType ?? null,
        trader: traders[r.trader] ? { name: traders[r.trader].name } : null,
      })),
      skillRequirements: list(l.skillRequirements).map((r) => ({ name: tr(en, skill(String(r.skill?.name ?? r.skill ?? r.name ?? ""))), level: r.level })),
    })),
  }));
}

/** Hideout crafts with the priced items they take and give. */
export function buildCrafts(crafts: unknown, items: ItemIndex, stations: StationInfo[]): CraftInfo[] {
  const stationName: Dict<string> = Object.fromEntries(stations.map((s) => [s.id, s.name]));
  const out: CraftInfo[] = [];
  for (const c of list(crafts)) {
    const product = items[c?.productItem?.item];
    if (!c?.id || !product) continue;
    const required = list(c.requiredItems).map((r) => ({
      count: r.count ?? 1,
      attributes: r.attributes?.tool ? [{ type: "tool" }] : [],
      item: items[r.item],
    }));
    if (required.some((r) => !r.item)) continue;
    out.push({
      id: c.id,
      duration: c.duration ?? 0,
      level: c.level ?? 1,
      station: { id: c.station, name: stationName[c.station] ?? "Hideout" },
      rewardItems: [{ count: c.productItem.count ?? 1, item: product }],
      requiredItems: required as CraftInfo["requiredItems"],
    });
  }
  return out;
}

/** A trader barter, by item id, as kept in the cache. */
export interface CompactBarter {
  id: string;
  trader: string;
  level: number;
  taskUnlock: string | null;
  required: { id: string; count: number }[];
  offered: { id: string; count: number };
}

export function buildBarters(barters: unknown, traders: Dict<Vendor>): CompactBarter[] {
  return list(barters)
    .filter((b) => b?.offeredItem?.item)
    .map((b, i) => ({
      id: String(b.id ?? i),
      trader: traders[b.trader]?.name ?? "Trader",
      level: b.minTraderLevel ?? b.level ?? 1,
      taskUnlock: typeof b.taskUnlock === "string" ? b.taskUnlock : b.taskUnlock?.id ?? null,
      required: list(b.requiredItems).map((r) => ({ id: String(r.item), count: r.count ?? 1 })),
      offered: { id: String(b.offeredItem.item), count: b.offeredItem.count ?? 1 },
    }));
}

/** Every round in the game, for the "same caliber" list. */
export function buildAmmo(items: ItemIndex): AmmoInfo[] {
  return Object.values(items)
    .filter((i) => i.properties && !i.types.includes("preset"))
    .map((i) => ({
      caliber: i.properties!.caliber,
      damage: i.properties!.damage,
      penetrationPower: i.properties!.penetrationPower,
      armorDamage: i.properties!.armorDamage,
      projectileCount: i.properties!.projectileCount,
      fragmentationChance: i.properties!.fragmentationChance,
      initialSpeed: i.properties!.initialSpeed,
      tracer: i.properties!.tracer,
      item: { id: i.id, name: i.name, shortName: i.shortName, avg24hPrice: i.avg24hPrice, lastLowPrice: i.lastLowPrice, buyFor: i.buyFor },
    }));
}

/** Name search like the in-game handbook: exact short name first, then names that start with the text. */
export function searchItems(items: ItemIndex, query: string, limit = 6): IndexedItem[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const words = q.split(/\s+/);
  const scored: { item: IndexedItem; score: number }[] = [];
  for (const it of Object.values(items)) {
    if (it.types.includes("preset") || it.types.includes("disabled")) continue;
    const name = it.name.toLowerCase();
    const short = it.shortName.toLowerCase();
    const hay = `${name} ${short}`;
    if (!words.every((w) => hay.includes(w))) continue;
    let score = 0;
    if (short === q) score += 100;
    if (name === q) score += 90;
    if (short.startsWith(q)) score += 30;
    if (name.startsWith(q)) score += 20;
    if (name.includes(q)) score += 10;
    score -= name.length / 100;
    scored.push({ item: it, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.item);
}

/**
 * Just the prices of every item, small enough to download hourly (the full item index is ~5 MB
 * and only changes with game patches). Vendors are listed once and referred to by position;
 * each item is [avg24h, lastLow, updated, sellFor, buyFor], with sellFor/buyFor as flat
 * [price, vendor index, price, vendor index, …] lists.
 */
export interface PriceTable {
  vendors: Vendor[];
  items: Dict<[number | null, number | null, string | null, number[], number[]]>;
}

export function buildPrices(items: ItemIndex): PriceTable {
  const vendors: Vendor[] = [];
  const at = new Map<string, number>();
  const vi = (v: Vendor) => {
    const key = `${v.normalizedName}|${v.name}`;
    let i = at.get(key);
    if (i == null) {
      i = vendors.push({ name: v.name, normalizedName: v.normalizedName }) - 1;
      at.set(key, i);
    }
    return i;
  };
  const flat = (list: { priceRUB: number | null; vendor: Vendor }[]) => list.flatMap((p) => [p.priceRUB ?? 0, vi(p.vendor)]);
  const out: PriceTable["items"] = {};
  for (const it of Object.values(items)) out[it.id] = [it.avg24hPrice, it.lastLowPrice, it.updated, flat(it.sellFor), flat(it.buyFor)];
  return { vendors, items: out };
}

/** The item index with newer prices filled in; items the price table doesn't list keep theirs. */
export function applyPrices(items: ItemIndex, prices: PriceTable): ItemIndex {
  const unflat = (list: number[]) => {
    const out: { priceRUB: number | null; vendor: Vendor }[] = [];
    for (let i = 0; i + 1 < list.length; i += 2) {
      const vendor = prices.vendors[list[i + 1]];
      if (vendor) out.push({ priceRUB: list[i] || null, vendor });
    }
    return out;
  };
  const out: ItemIndex = {};
  for (const [id, it] of Object.entries(items)) {
    const p = prices.items?.[id];
    out[id] = p ? { ...it, avg24hPrice: p[0], lastLowPrice: p[1], updated: p[2], sellFor: unflat(p[3]), buyFor: unflat(p[4]) } : it;
  }
  return out;
}

/**
 * Small, fast-changing game facts the app refreshes often: trader restock times, flea fee rates,
 * the base scav cooldown and recent Goons sightings (tarkov.dev's player reports).
 */
export interface GameInfo {
  traders: { name: string; normalizedName: string; resetTime: string | null }[];
  flea: { offerRate: number; requirementRate: number; minLevel: number | null };
  scavCooldownSeconds: number | null;
  /** Newest first; map is the tarkov.dev normalizedName (e.g. "customs"). */
  goons: { map: string; mapName: string; at: number }[];
  /** The newest game patch BSG announced on Steam (our database only; missing when read from tarkov.dev). */
  patch?: { title: string; url: string; at: number } | null;
}

/** Builds GameInfo from the traders file, the items file (fleaMarket, settings) and the maps file. */
export function buildGame(traders: Dict | undefined, tradersEn: Lang | undefined, itemsFile: Dict | undefined, mapsFile: Dict | undefined, mapsEn?: Lang): GameInfo {
  const fm = itemsFile?.fleaMarket ?? {};
  const rate = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1 ? v : 0.05);
  const maps: Dict = mapsFile?.maps ?? {};
  const goons = list(mapsFile?.goonReports)
    .map((g) => {
      const m = maps[String(g?.map)];
      const at = Number(g?.timestamp);
      return m && Number.isFinite(at) ? { map: String(m.normalizedName ?? ""), mapName: tr(mapsEn, m.name) || String(m.normalizedName ?? ""), at } : null;
    })
    .filter((g): g is GameInfo["goons"][number] => !!g && !!g.map)
    .sort((a, b) => b.at - a.at)
    .slice(0, 20);
  const cd = itemsFile?.settings?.scavCooldownSeconds;
  return {
    traders: list(traders)
      .filter((t) => t?.id)
      .map((t) => ({ name: tr(tradersEn, t.name), normalizedName: String(t.normalizedName ?? ""), resetTime: typeof t.resetTime === "string" ? t.resetTime : null })),
    flea: { offerRate: rate(fm.sellOfferFeeRate), requirementRate: rate(fm.sellRequirementFeeRate), minLevel: typeof fm.minPlayerLevel === "number" ? fm.minPlayerLevel : null },
    scavCooldownSeconds: typeof cd === "number" && cd > 0 && cd < 86400 ? cd : null,
    goons,
  };
}

/**
 * Roubles the flea market charges to list `count` items at `price` each (tarkov.dev's and the wiki's
 * formula), before the Intelligence Center and Hideout Management discounts. Null if unknown.
 */
export function fleaFee(basePrice: number | null | undefined, price: number | null | undefined, rates: { offerRate: number; requirementRate: number }, count = 1): number | null {
  if (!basePrice || !price || basePrice <= 0 || price <= 0) return null;
  let po = Math.log10(basePrice / price);
  let pr = Math.log10(price / basePrice);
  if (price < basePrice) po = Math.pow(po, 1.08);
  else pr = Math.pow(pr, 1.08);
  return Math.ceil(basePrice * rates.offerRate * Math.pow(4, po) * count + price * rates.requirementRate * Math.pow(4, pr) * count);
}
