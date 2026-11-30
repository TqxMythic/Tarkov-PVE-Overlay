// Rules that keep our Supabase copy of the game data safe from a bad tarkov.dev file.
// Shared by the sync-data Edge Function and the tests (no Electron or Deno imports).

/** Entries in a dataset: list length, or the number of keys (maps: number of maps; prices: items). */
export function datasetSize(data: unknown): number {
  if (Array.isArray(data)) return data.length;
  if (!data || typeof data !== "object") return 0;
  const o = data as Record<string, unknown>;
  for (const k of ["maps", "items", "traders"]) {
    const v = o[k];
    if (v && typeof v === "object") return Array.isArray(v) ? v.length : Object.keys(v).length;
  }
  return Object.keys(o).length;
}

/** A new copy with more than 15% fewer entries than ours is probably broken: keep ours. */
export function shrankTooMuch(oldSize: number, newSize: number): boolean {
  return oldSize >= 10 && newSize < oldSize * 0.85;
}
