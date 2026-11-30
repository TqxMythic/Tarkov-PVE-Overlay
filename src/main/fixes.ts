// Our own corrections on top of tarkov.dev's data (the `fixes` table in the overlay's Supabase
// database). The sync job applies them before saving, so every copy of the app gets them.
// No Electron imports: the sync script and the tests use this too.

export interface Fix {
  id?: number;
  mode: "pve" | "regular" | "both";
  dataset: string;
  /** Item / quest / station id; "questId/objectiveId" for one quest step; map normalizedName for maps
   *  (maps patches: extracts, bosses, addBosses, mines, snipers, loot, locks). */
  target: string;
  /** Merged into the target. {"_delete": true} removes it. A target that doesn't exist is added. */
  patch: Record<string, unknown>;
  enabled?: boolean;
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** Objects merge key by key; arrays and plain values are replaced. */
export function merge<T>(base: T, patch: Record<string, unknown>): T {
  if (!isObj(base)) return structuredClone(patch) as T;
  const out: Record<string, any> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype" || k === "_delete") continue;
    out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : structuredClone(v);
  }
  return out as T;
}

function patchList(list: any[], key: string, patch: Record<string, unknown>, idField = "id"): any[] {
  const i = list.findIndex((x) => x?.[idField] === key);
  if (patch._delete) return i >= 0 ? list.filter((_, j) => j !== i) : list;
  if (i < 0) return [...list, merge({ [idField]: key }, patch)];
  const out = list.slice();
  out[i] = merge(list[i], patch);
  return out;
}

/** Applies the fixes for one dataset and mode; returns the new data and how many applied. */
export function applyFixes<T>(dataset: string, mode: "pve" | "regular", data: T, fixes: Fix[]): { data: T; applied: number } {
  let out: any = data;
  let applied = 0;
  for (const f of fixes) {
    if (f.enabled === false || f.dataset !== dataset || (f.mode !== "both" && f.mode !== mode) || !isObj(f.patch) || !f.target) continue;
    if (dataset === "maps") {
      // maps: { maps, extracts: {normalizedName → Extract[]}, bosses: {normalizedName → BossSpawn[]} };
      // a fix replaces a map's extracts, boss spawns and/or minefields.
      if (!["extracts", "bosses", "addBosses", "mines", "snipers", "loot", "locks"].some((k) => Array.isArray(f.patch[k]))) continue;
      if (Array.isArray(f.patch.extracts)) out = { ...out, extracts: { ...out.extracts, [f.target]: f.patch.extracts } };
      if (Array.isArray(f.patch.bosses)) out = { ...out, bosses: { ...(out.bosses ?? {}), [f.target]: f.patch.bosses } };
      // addBosses: extra spawn spots on top of tarkov.dev's (bosses replaces the whole list).
      if (Array.isArray(f.patch.addBosses)) out = { ...out, bosses: { ...(out.bosses ?? {}), [f.target]: [...(out.bosses?.[f.target] ?? []), ...f.patch.addBosses] } };
      if (Array.isArray(f.patch.mines)) out = { ...out, mines: { ...(out.mines ?? {}), [f.target]: f.patch.mines } };
      if (Array.isArray(f.patch.snipers)) out = { ...out, snipers: { ...(out.snipers ?? {}), [f.target]: f.patch.snipers } };
      if (Array.isArray(f.patch.loot)) out = { ...out, loot: { ...(out.loot ?? {}), [f.target]: f.patch.loot } };
      if (Array.isArray(f.patch.locks)) out = { ...out, locks: { ...(out.locks ?? {}), [f.target]: f.patch.locks } };
    } else if (dataset === "tasks" && f.target.includes("/")) {
      const [taskId, objId] = f.target.split("/");
      const t = (out as any[]).find((x) => x?.id === taskId);
      if (!t) continue;
      out = patchList(out, taskId, { objectives: patchList(t.objectives ?? [], objId, f.patch) });
    } else if (Array.isArray(out)) {
      out = patchList(out, f.target, f.patch);
    } else if (isObj(out)) {
      if (f.patch._delete) {
        const { [f.target]: _gone, ...rest } = out;
        out = rest;
      } else out = { ...out, [f.target]: merge(out[f.target] ?? { id: f.target }, f.patch) };
    } else continue;
    applied++;
  }
  return { data: out, applied };
}
