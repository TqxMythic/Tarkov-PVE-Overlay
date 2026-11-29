// Map SVGs and extract positions from tarkov.dev, cached on disk so maps work offline after the first load.
import { app, net } from "electron";
import { existsSync, promises as fs } from "node:fs";
import { join } from "node:path";
import { MAPS } from "./mapData";
import type { Extract, GameMode, MapAssets } from "../shared/types";
import { EXTRACTS } from "./queries";

const cacheDir = () => join(app.getPath("userData"), "map-cache");
const EXTRACTS_MAX_AGE = 24 * 3600_000;

export async function getMapAssets(key: string, gameMode: GameMode): Promise<MapAssets | null> {
  const config = MAPS[key];
  if (!config) return null;
  const [svg, extracts] = await Promise.all([getSvg(key, config.svgPath), getExtracts(key, gameMode)]);
  return { config, svg, extracts };
}

async function getSvg(key: string, url: string): Promise<string | null> {
  const file = join(cacheDir(), `${key}.svg`);
  if (existsSync(file)) return fs.readFile(file, "utf8");
  try {
    const res = await net.fetch(url);
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    const svg = await res.text();
    await fs.mkdir(cacheDir(), { recursive: true });
    await fs.writeFile(file, svg);
    return svg;
  } catch (err) {
    console.warn("Map SVG:", err);
    return null;
  }
}



let extractsMem: { at: number; mode: GameMode; byMap: Record<string, Extract[]> } | null = null;

async function getExtracts(key: string, gameMode: GameMode): Promise<Extract[]> {
  const file = join(cacheDir(), `extracts-${gameMode}.json`);
  if (!extractsMem || extractsMem.mode !== gameMode) {
    try {
      extractsMem = { mode: gameMode, ...JSON.parse(await fs.readFile(file, "utf8")) };
    } catch {
      extractsMem = null;
    }
  }
  if (!extractsMem || Date.now() - extractsMem.at > EXTRACTS_MAX_AGE) {
    try {
      const res = await net.fetch("https://api.tarkov.dev/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: EXTRACTS, variables: { gameMode } }),
      });
      if (!res.ok) throw new Error(`tarkov.dev answered ${res.status}`);
      const json = (await res.json()) as {
        data?: { maps: { normalizedName: string; extracts: { name: string; faction: string; position: { x: number; z: number } | null }[] }[] };
      };
      const byMap: Record<string, Extract[]> = {};
      for (const m of json.data?.maps ?? []) {
        byMap[m.normalizedName] = (m.extracts ?? [])
          .filter((e) => e.position)
          .map((e) => ({ name: e.name, faction: e.faction, x: e.position!.x, z: e.position!.z }));
      }
      extractsMem = { at: Date.now(), mode: gameMode, byMap };
      await fs.mkdir(cacheDir(), { recursive: true });
      await fs.writeFile(file, JSON.stringify({ at: extractsMem.at, byMap }));
    } catch (err) {
      console.warn("Extracts:", err);
    }
  }
  return extractsMem?.byMap[key] ?? [];
}
