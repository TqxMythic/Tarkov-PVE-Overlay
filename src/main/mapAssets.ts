// Map SVGs and extract positions from tarkov.dev, cached on disk so maps work offline after the first load.
import { app, net } from "electron";
import { existsSync, promises as fs } from "node:fs";
import { join } from "node:path";
import { MAPS } from "./mapData";
import type { Extract, GameMode, MapAssets } from "../shared/types";
import { getMapMeta } from "./tarkovData";

const cacheDir = () => join(app.getPath("userData"), "map-cache");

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



async function getExtracts(key: string, gameMode: GameMode): Promise<Extract[]> {
  const meta = await getMapMeta(gameMode);
  if (meta.error) console.warn("Extracts:", meta.error);
  return meta.value?.extracts[key] ?? [];
}
