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
  buildAmmo, buildBarters, buildCrafts, buildHideout, buildItems, buildMaps, buildTasks, buildTraders,
  type CompactBarter, type ItemIndex, type Lang, type MapMeta, type Vendor,
} from "./jsonData";

const dir = () => join(app.getPath("userData"), "data-cache");
const BASE = "https://json.tarkov.dev";

/** One JSON file from tarkov.dev; returns its `data`. */
export async function fetchJson<T = any>(mode: GameMode, file: string): Promise<T> {
  const res = await net.fetch(`${BASE}/${mode}/${file}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`tarkov.dev (${file}) answered ${res.status}`);
  const json = (await res.json()) as { data?: T };
  if (json?.data == null) throw new Error(`tarkov.dev (${file}) returned no data`);
  return json.data;
}

/** A dataset from our Supabase copy, or null if it's missing, unreachable or more than 6 hours old. */
async function fromDb<T>(mode: GameMode, name: string): Promise<T | null> {
  try {
    const url = `${SUPABASE_URL}/rest/v1/datasets?select=data,updated_at&mode=eq.${mode}&name=eq.${name}`;
    const res = await net.fetch(url, { headers: { apikey: SUPABASE_KEY, Accept: "application/json" } });
    if (!res.ok) return null;
    const row = ((await res.json()) as { data: T; updated_at: string }[])[0];
    if (!row || Date.now() - Date.parse(row.updated_at) > 6 * 3600_000) return null;
    return row.data;
  } catch {
    return null;
  }
}

const mem = new Map<string, { at: number; value: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();

/** Returns cached data younger than maxAgeMs, else fetches; falls back to stale cache on failure. */
async function cached<T>(key: string, maxAgeMs: number, fetcher: () => Promise<T>): Promise<{ value: T | null; error: string | null }> {
  let entry = mem.get(key) as { at: number; value: T } | undefined;
  if (!entry) {
    try {
      entry = JSON.parse(await fs.readFile(join(dir(), `${key}.json`), "utf8"));
      if (entry) mem.set(key, entry);
    } catch {
      /* no cache yet */
    }
  }
  if (entry && Date.now() - entry.at < maxAgeMs) return { value: entry.value, error: null };
  try {
    // Several panels ask at once on startup; download each file only once.
    let job = inFlight.get(key) as Promise<T> | undefined;
    if (!job) {
      job = fetcher();
      inFlight.set(key, job);
      job.finally(() => inFlight.delete(key)).catch(() => undefined);
    }
    const value = await job;
    entry = { at: Date.now(), value };
    mem.set(key, entry);
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(join(dir(), `${key}.json`), JSON.stringify(entry));
    return { value, error: null };
  } catch (err) {
    return { value: entry?.value ?? null, error: err instanceof Error ? err.message : String(err) };
  }
}

const HOUR = 3600_000;

async function must<T>(r: Promise<{ value: T | null; error: string | null }>): Promise<T> {
  const { value, error } = await r;
  if (value == null) throw new Error(error ?? "tarkov.dev data unavailable");
  return value;
}

export function getTraders(mode: GameMode) {
  return cached<Record<string, Vendor>>(`j-traders-${mode}`, 24 * HOUR, async () => {
    const db = await fromDb<Record<string, Vendor>>(mode, "traders");
    if (db) return db;
    const [t, en] = await Promise.all([fetchJson(mode, "traders"), fetchJson<Lang>(mode, "traders_en")]);
    return buildTraders(t, en);
  });
}

/** Every item with prices. Prices move, so this refreshes hourly (the file is ~17 MB). */
export function getItems(mode: GameMode) {
  return cached<ItemIndex>(`j-items-${mode}`, HOUR, async () => {
    const db = await fromDb<ItemIndex>(mode, "items");
    if (db) return db;
    const traders = await must(getTraders(mode));
    const [data, en] = await Promise.all([fetchJson<{ items: unknown }>(mode, "items"), fetchJson<Lang>(mode, "items_en")]);
    return buildItems(data.items as Record<string, unknown>, en, traders);
  });
}

export function getMapMeta(mode: GameMode) {
  // "maps5": copies cached before 0.2.4 lack loot and locks (older ones snipers, bosses, mines).
  return cached<MapMeta>(`j-maps5-${mode}`, 24 * HOUR, async () => {
    const db = await fromDb<MapMeta>(mode, "maps");
    if (db) return db;
    const [data, en] = await Promise.all([fetchJson<{ maps: unknown }>(mode, "maps"), fetchJson<Lang>(mode, "maps_en")]);
    return buildMaps(data.maps as Record<string, unknown>, en, (data as { lootContainers?: Record<string, unknown> }).lootContainers);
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
    const db = await fromDb<TaskInfo[]>(mode, "tasks");
    if (db) return db;
    const [items, traders, maps] = await Promise.all([must(getItems(mode)), must(getTraders(mode)), must(getMapMeta(mode))]);
    const [data, en] = await Promise.all([fetchJson<{ tasks: unknown }>(mode, "tasks"), fetchJson<Lang>(mode, "tasks_en")]);
    return buildTasks(data.tasks as Record<string, unknown>, en, items, traders, maps.maps);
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
    const db = await fromDb<StationInfo[]>(mode, "hideout");
    if (db) return db;
    const [items, traders] = await Promise.all([must(getItems(mode)), must(getTraders(mode))]);
    const [data, en] = await Promise.all([fetchJson(mode, "hideout"), fetchJson<Lang>(mode, "hideout_en")]);
    return buildHideout(data, en, items, traders);
  });
}

/** Crafts with current prices, rebuilt whenever the item prices refresh. */
export async function getCrafts(mode: GameMode): Promise<{ value: CraftInfo[] | null; error: string | null }> {
  const [items, stations, raw] = await Promise.all([
    getItems(mode),
    getHideout(mode),
    cached<unknown>(`j-crafts-${mode}`, 24 * HOUR, async () => (await fromDb(mode, "crafts")) ?? fetchJson(mode, "crafts")),
  ]);
  const error = items.error ?? stations.error ?? raw.error;
  if (!items.value || !raw.value) return { value: null, error };
  return { value: buildCrafts(raw.value, items.value, stations.value ?? []), error };
}

export function getBarters(mode: GameMode) {
  return cached<CompactBarter[]>(`j-barters-${mode}`, 6 * HOUR, async () => (await fromDb<CompactBarter[]>(mode, "barters")) ?? buildBarters(await fetchJson(mode, "barters"), await must(getTraders(mode))));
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

/** Every round in the game, for the "same caliber" list in the price check. */
export async function getAmmo(mode: GameMode): Promise<{ value: AmmoInfo[] | null; error: string | null }> {
  const items = await getItems(mode);
  return { value: items.value ? buildAmmo(items.value) : null, error: items.error };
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
