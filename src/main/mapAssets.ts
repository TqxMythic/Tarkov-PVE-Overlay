// Map SVGs, extract positions and boss spawn spots from tarkov.dev, cached on disk so maps work offline after the first load.
import { app, net } from "electron";
import { existsSync, promises as fs } from "node:fs";
import { join } from "node:path";
import { MAPS } from "./mapData";
import type { GameMode, MapAssets } from "../shared/types";
import { getItems, getMapMeta } from "./tarkovData";

const cacheDir = () => join(app.getPath("userData"), "map-cache");

export async function getMapAssets(key: string, gameMode: GameMode): Promise<MapAssets | null> {
  const config = MAPS[key];
  if (!config) return null;
  const [svg, meta, items] = await Promise.all([getSvg(key, config.svgPath), getMapMeta(gameMode), getItems(gameMode)]);
  if (meta.error) console.warn("Map data:", meta.error);
  const m = meta.value;
  const locks = (m?.locks?.[key] ?? []).map((l) => {
    const it = items.value?.[l.keyId];
    const keyName = it?.name ?? "Unknown key";
    return { ...l, keyName, keyShort: it?.shortName || keyName, marked: /marked/i.test(keyName) };
  });
  return {
    config,
    svg,
    extracts: m?.extracts[key] ?? [],
    bosses: m?.bosses?.[key] ?? [],
    mines: m?.mines?.[key] ?? [],
    snipers: m?.snipers?.[key] ?? [],
    loot: m?.loot?.[key] ?? [],
    locks,
  };
}

async function getSvg(key: string, url: string): Promise<string | null> {
  const file = join(cacheDir(), `${key}.svg`);
  if (existsSync(file)) return fs.readFile(file, "utf8");
  try {
    const res = await net.fetch(url, { signal: AbortSignal.timeout(30_000) });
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

