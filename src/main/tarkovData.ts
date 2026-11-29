// Quest, craft and item-name data from tarkov.dev, cached on disk so panels still work offline.
import { app, net } from "electron";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { AMMO, CRAFTS, HIDEOUT, ITEM_NAMES, TASKS } from "./queries";
import type { GameMode } from "../shared/types";

const dir = () => join(app.getPath("userData"), "data-cache");

export async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await net.fetch("https://api.tarkov.dev/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`tarkov.dev answered ${res.status}`);
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join("; "));
  if (!json.data) throw new Error("tarkov.dev returned no data");
  return json.data;
}

const mem = new Map<string, { at: number; value: unknown }>();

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
    const value = await fetcher();
    entry = { at: Date.now(), value };
    mem.set(key, entry);
    await fs.mkdir(dir(), { recursive: true });
    await fs.writeFile(join(dir(), `${key}.json`), JSON.stringify(entry));
    return { value, error: null };
  } catch (err) {
    return { value: entry?.value ?? null, error: err instanceof Error ? err.message : String(err) };
  }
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
  return cached(`tasks3-${mode}`, 24 * 3600_000, async () => (await gql<{ tasks: TaskInfo[] }>(TASKS, { gameMode: mode })).tasks);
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

/** Crafts with PVE/PVP prices. Prices move, so this refreshes every 30 minutes. */
export function getCrafts(mode: GameMode) {
  return cached(`crafts2-${mode}`, 30 * 60_000, async () => (await gql<{ crafts: CraftInfo[] }>(CRAFTS, { gameMode: mode })).crafts);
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
  return cached(`hideout-${mode}`, 24 * 3600_000, async () => (await gql<{ hideoutStations: StationInfo[] }>(HIDEOUT, { gameMode: mode })).hideoutStations);
}

export interface AmmoInfo {
  caliber: string | null;
  damage: number;
  penetrationPower: number;
  armorDamage: number;
  projectileCount: number | null;
  item: { id: string; name: string; shortName: string; avg24hPrice: number | null; lastLowPrice: number | null; buyFor?: { priceRUB: number | null }[] | null };
}

/** Every round in the game, for the "same caliber" list in the price check. */
export function getAmmo(mode: GameMode) {
  return cached(`ammo-${mode}`, 30 * 60_000, async () => (await gql<{ ammo: AmmoInfo[] }>(AMMO, { gameMode: mode })).ammo);
}

/** id → name for items seen in flea messages. Names don't change, so they're kept forever. */
let names: Record<string, string> | null = null;
export async function getItemNames(ids: string[]): Promise<Record<string, string>> {
  const file = join(dir(), "item-names.json");
  if (!names) names = JSON.parse(await fs.readFile(file, "utf8").catch(() => "{}"));
  const known = names!;
  const missing = [...new Set(ids.filter((id) => id && !known[id]))];
  if (missing.length) {
    try {
      const data = await gql<{ items: { id: string; name: string }[] }>(ITEM_NAMES, { ids: missing });
      for (const it of data.items) if (it?.id) known[it.id] = it.name;
      await fs.mkdir(dir(), { recursive: true });
      await fs.writeFile(file, JSON.stringify(known));
    } catch (err) {
      console.warn("Item names:", err);
    }
  }
  return known;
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
