// Quest, craft, hideout, item and map data from tarkov.dev's static JSON files
// (https://json.tarkov.dev/<mode>/<file>), cached on disk so panels still work offline.
// The GraphQL API went down in July 2026; these files are what tarkov.dev itself now serves.
// First choice is our own Supabase copy (same data plus our fixes, refreshed hourly);
// if that's unreachable or out of date, the overlay builds the data from tarkov.dev directly.
import { app, net } from "electron";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import type { GameMode } from "../shared/types";
import { SUPABASE_KEY, SUPABASE_URL } from "./dbConfig";
import {
  applyPrices, buildAmmo, buildBarters, buildCrafts, buildGame, buildHideout, buildItems, buildMaps, buildPrices, buildTasks, buildTraders,
  type CompactBarter, type GameInfo, type ItemIndex, type Lang, type MapMeta, type PriceTable, type Vendor,
} from "./jsonData";
import { createCache, fromFirst as firstOf, type CacheEntry } from "./dataCache";

const dir = () => join(app.getPath("userData"), "data-cache");
const BASE = "https://json.tarkov.dev";
/** A download that hangs is given up after this, so the fallbacks get their turn. */
const DB_TIMEOUT_MS = 30_000;
const TARKOV_DEV_TIMEOUT_MS = 90_000; // the item file is ~17 MB

/** One JSON file from tarkov.dev; returns its `data`. */
export async function fetchJson<T = any>(mode: GameMode, file: string): Promise<T> {
  const res = await net.fetch(`${BASE}/${mode}/${file}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TARKOV_DEV_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`tarkov.dev (${file}) answered ${res.status}`);
  const json = (await res.json()) as { data?: T };
  if (json?.data == null) throw new Error(`tarkov.dev (${file}) returned no data`);
  return json.data;
}

/**
 * A dataset from our Supabase copy, or null if it's missing, unreachable or more than 6 hours old.
 * With anyAge, an old copy is fine too: the last resort when tarkov.dev is down as well, so the
 * overlay keeps working from our database even if tarkov.dev goes away.
 */
async function fromDb<T>(mode: GameMode, name: string, anyAge = false): Promise<T | null> {
  try {
    const url = `${SUPABASE_URL}/rest/v1/datasets?select=data,updated_at&mode=eq.${mode}&name=eq.${name}`;
    const res = await net.fetch(url, { headers: { apikey: SUPABASE_KEY, Accept: "application/json" }, signal: AbortSignal.timeout(DB_TIMEOUT_MS) });
    if (!res.ok) return null;
    const row = ((await res.json()) as { data: T; updated_at: string }[])[0];
    if (!row || (!anyAge && Date.now() - Date.parse(row.updated_at) > 6 * 3600_000)) return null;
    return row.data;
  } catch {
    return null;
  }
}

/**
 * Our fresh copy, then tarkov.dev, then our copy however old it is. `name` is the dataset the
 * first source reads; the last resort reads the same one.
 */
function fromFirst<T>(sources: (() => Promise<T | null>)[], fallback?: { mode: GameMode; name: string }): Promise<T> {
  return firstOf(fallback ? [...sources, () => fromDb<T>(fallback.mode, fallback.name, true)] : sources);
}

const cache = createCache({
  read: async (key) => JSON.parse(await fs.readFile(join(dir(), `${key}.json`), "utf8")) as CacheEntry,
  write: async (key, entry) => {
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(join(dir(), `${key}.json`), JSON.stringify(entry));
  },
});
const cached = cache.cached;

const HOUR = 3600_000;

async function must<T>(r: Promise<{ value: T | null; error: string | null }>): Promise<T> {
  const { value, error } = await r;
  if (value == null) throw new Error(error ?? "tarkov.dev data unavailable");
  return value;
}

export function getTraders(mode: GameMode) {
  return cached<Record<string, Vendor>>(`j-traders-${mode}`, 24 * HOUR, async () => {
    return fromFirst([
      () => fromDb<Record<string, Vendor>>(mode, "traders"),
      async () => {
        const [t, en] = await Promise.all([fetchJson(mode, "traders"), fetchJson<Lang>(mode, "traders_en")]);
        return buildTraders(t, en);
      },
    ], { mode, name: "traders" });
  });
}

/** The full item index (~5 MB from our database, ~17 MB from tarkov.dev). */
function downloadItems(mode: GameMode): Promise<ItemIndex> {
  return fromFirst([
    () => fromDb<ItemIndex>(mode, "items"),
    async () => {
      const traders = await must(getTraders(mode));
      const [data, en] = await Promise.all([fetchJson<{ items: unknown }>(mode, "items"), fetchJson<Lang>(mode, "items_en")]);
      return buildItems(data.items as Record<string, unknown>, en, traders);
    },
  ], { mode, name: "items" });
}

/** Names, sizes and ammo stats only change with game patches: downloaded once a day. */
function getItemBase(mode: GameMode) {
  // "items2": copies cached before 0.3.0 lack basePrice (needed for the flea fee).
  return cached<ItemIndex>(`j-items2-${mode}`, 24 * HOUR, () => downloadItems(mode));
}

/**
 * Prices move, so they refresh hourly, from the small "prices" dataset. If that's missing, they're
 * taken from a full item download instead.
 */
function getPrices(mode: GameMode) {
  return cached<PriceTable>(`j-prices-${mode}`, HOUR, () =>
    fromFirst([() => fromDb<PriceTable>(mode, "prices"), async () => buildPrices(await downloadItems(mode))], { mode, name: "prices" }),
  );
}

/** The merged index is rebuilt only when the items or the prices change. */
const merged = new WeakMap<ItemIndex, { prices: PriceTable; value: ItemIndex }>();

/** Every item with current prices. */
export async function getItems(mode: GameMode): Promise<{ value: ItemIndex | null; error: string | null }> {
  const [base, prices] = await Promise.all([getItemBase(mode), getPrices(mode)]);
  const error = base.error ?? prices.error;
  if (!base.value || !prices.value) return { value: base.value, error };
  let m = merged.get(base.value);
  if (!m || m.prices !== prices.value) {
    m = { prices: prices.value, value: applyPrices(base.value, prices.value) };
    merged.set(base.value, m);
  }
  return { value: m.value, error };
}

/** Trader restocks, flea fee rates, scav cooldown and Goons reports: small and refreshed every 20 minutes. */
export function getGame(mode: GameMode) {
  return cached<GameInfo>(`j-game-${mode}`, HOUR / 3, () =>
    fromFirst(
      [
        () => fromDb<GameInfo>(mode, "game"),
        async () => {
          const [t, ten, items, maps, men] = await Promise.all([
            fetchJson(mode, "traders"), fetchJson<Lang>(mode, "traders_en"), fetchJson<Record<string, unknown>>(mode, "items"),
            fetchJson<Record<string, unknown>>(mode, "maps"), fetchJson<Lang>(mode, "maps_en"),
          ]);
          return buildGame(t, ten, { fleaMarket: items.fleaMarket, settings: items.settings }, maps, men);
        },
      ],
      { mode, name: "game" },
    ),
  );
}

export function getMapMeta(mode: GameMode) {
  // "maps5": copies cached before 0.2.4 lack loot and locks (older ones snipers, bosses, mines).
  return cached<MapMeta>(`j-maps5-${mode}`, 24 * HOUR, async () => {
    return fromFirst([
      () => fromDb<MapMeta>(mode, "maps"),
      async () => {
        const [data, en] = await Promise.all([fetchJson<{ maps: unknown }>(mode, "maps"), fetchJson<Lang>(mode, "maps_en")]);
        return buildMaps(data.maps as Record<string, unknown>, en, (data as { lootContainers?: Record<string, unknown> }).lootContainers);
      },
    ], { mode, name: "maps" });
  });
}

export interface TaskInfo {
  id: string;
  name: string;
  minPlayerLevel?: number | null;
  wikiLink?: string | null;
  kappaRequired?: boolean | null;
  trader: { name: string } | null;
  map: { name: string; normalizedName?: string } | null;
  objectives: {
    id?: string | null;
    type: string;
    description?: string;
    optional: boolean;
    maps: { name: string; normalizedName?: string }[];
    count?: number;
    foundInRaid?: boolean;
    items?: { id: string; name: string; shortName: string }[];
    /** Any one key from each inner list opens what's needed. */
    requiredKeys?: ({ shortName: string } | null)[][] | null;
    /** Where the step happens (zone centres), in game coordinates. */
    zones?: ({ map: { normalizedName: string } | null; position: { x: number; y: number; z: number } | null } | null)[] | null;
    /** Where a quest item can spawn. */
    possibleLocations?: ({ map: { normalizedName: string } | null; positions: ({ x: number; y: number; z: number } | null)[] | null } | null)[] | null;
  }[];
}

export function getTasks(mode: GameMode) {
  return cached<TaskInfo[]>(`j-tasks-${mode}`, 24 * HOUR, async () => {
    return fromFirst([
      () => fromDb<TaskInfo[]>(mode, "tasks"),
      async () => {
        const [items, traders, maps] = await Promise.all([must(getItems(mode)), must(getTraders(mode)), must(getMapMeta(mode))]);
        const [data, en] = await Promise.all([fetchJson<{ tasks: unknown }>(mode, "tasks"), fetchJson<Lang>(mode, "tasks_en")]);
        return buildTasks(data.tasks as Record<string, unknown>, en, items, traders, maps.maps);
      },
    ], { mode, name: "tasks" });
  });
}

interface PricedItem {
  id: string;
  name: string;
  avg24hPrice: number | null;
  lastLowPrice: number | null;
  sellFor?: { priceRUB: number | null }[] | null;
  buyFor?: { priceRUB: number | null }[] | null;
}
export interface CraftInfo {
  id: string;
  duration: number;
  level: number;
  station: { id?: string; name: string };
  rewardItems: { count: number; item: PricedItem }[];
  requiredItems: { count: number; attributes: { type: string }[] | null; item: PricedItem }[];
}

export interface StationInfo {
  id: string;
  name: string;
  normalizedName: string;
  levels: {
    /** tarkov.dev's id for this level (TarkovTracker uses it too); missing in data saved before 0.3.0. */
    id?: string;
    level: number;
    constructionTime: number;
    itemRequirements: { count: number; item: { id: string; name: string; shortName: string } | null }[];
    stationLevelRequirements: { level: number; station: { id: string; name: string } | null }[];
    traderRequirements: { value: number | null; requirementType: string | null; trader: { name: string } | null }[];
    skillRequirements: { name: string; level: number }[];
  }[];
}

/** Hideout stations and what each level needs. Changes only with game patches. */
export function getHideout(mode: GameMode) {
  return cached<StationInfo[]>(`j-hideout-${mode}`, 24 * HOUR, async () => {
    return fromFirst([
      () => fromDb<StationInfo[]>(mode, "hideout"),
      async () => {
        const [items, traders] = await Promise.all([must(getItems(mode)), must(getTraders(mode))]);
        const [data, en] = await Promise.all([fetchJson(mode, "hideout"), fetchJson<Lang>(mode, "hideout_en")]);
        return buildHideout(data, en, items, traders);
      },
    ], { mode, name: "hideout" });
  });
}

/** Crafts with current prices, rebuilt whenever the item prices refresh. */
export async function getCrafts(mode: GameMode): Promise<{ value: CraftInfo[] | null; error: string | null }> {
  const [items, stations, raw] = await Promise.all([
    getItems(mode),
    getHideout(mode),
    cached<unknown>(`j-crafts-${mode}`, 24 * HOUR, () => fromFirst([() => fromDb(mode, "crafts"), () => fetchJson(mode, "crafts")], { mode, name: "crafts" })),
  ]);
  const error = items.error ?? stations.error ?? raw.error;
  if (!items.value || !raw.value) return { value: null, error };
  const st = stations.value ?? [];
  if (!craftMemo || craftMemo.raw !== raw.value || craftMemo.items !== items.value || craftMemo.stations !== st) {
    craftMemo = { raw: raw.value, items: items.value, stations: st, value: buildCrafts(raw.value, items.value, st) };
  }
  return { value: craftMemo.value, error };
}
/** Crafts are rebuilt only when their inputs change (the between-raid panels ask often). */
let craftMemo: { raw: unknown; items: ItemIndex; stations: StationInfo[]; value: CraftInfo[] } | null = null;

export function getBarters(mode: GameMode) {
  return cached<CompactBarter[]>(`j-barters-${mode}`, 6 * HOUR, () =>
    fromFirst([
      () => fromDb<CompactBarter[]>(mode, "barters"),
      async () => buildBarters(await fetchJson(mode, "barters"), await must(getTraders(mode))),
    ], { mode, name: "barters" }),
  );
}

export interface AmmoInfo {
  caliber: string | null;
  damage: number;
  penetrationPower: number;
  armorDamage: number;
  projectileCount: number | null;
  fragmentationChance?: number;
  initialSpeed?: number | null;
  tracer?: boolean;
  item: { id: string; name: string; shortName: string; avg24hPrice: number | null; lastLowPrice: number | null; buyFor?: { priceRUB: number | null }[] | null };
}

const ammoMemo = new WeakMap<ItemIndex, AmmoInfo[]>();

/** Every round in the game, for the "same caliber" list in the price check. */
export async function getAmmo(mode: GameMode): Promise<{ value: AmmoInfo[] | null; error: string | null }> {
  const items = await getItems(mode);
  if (!items.value) return { value: null, error: items.error };
  let ammo = ammoMemo.get(items.value);
  if (!ammo) ammoMemo.set(items.value, (ammo = buildAmmo(items.value)));
  return { value: ammo, error: items.error };
}

/** id → name for items seen in flea messages. */
export async function getItemNames(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!ids.length) return out;
  const items = (await getItems("pve")).value ?? (await getItems("regular")).value ?? {};
  for (const id of ids) if (items[id]) out[id] = items[id].name;
  return out;
}

/** Best price an item sells for (traders or flea, before flea fees). */
export function sellValue(i: PricedItem): number | null {
  const best = Math.max(0, ...(i.sellFor ?? []).map((p) => p.priceRUB ?? 0));
  return best || i.avg24hPrice || i.lastLowPrice || null;
}

/** Cheapest place to buy an item (traders or flea). */
export function buyCost(i: PricedItem): number | null {
  const prices = (i.buyFor ?? []).map((p) => p.priceRUB ?? 0).filter((p) => p > 0);
  return prices.length ? Math.min(...prices) : i.avg24hPrice || i.lastLowPrice || null;
}
