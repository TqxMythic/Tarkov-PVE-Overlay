// Copies tarkov.dev's JSON files into the overlay's own Supabase database, with our fixes applied.
// Run hourly by the "Sync data" workflow. Needs the SUPABASE_SYNC_TOKEN secret (write access).
// Run locally with: npm run build && SUPABASE_SYNC_TOKEN=... node scripts/sync-supabase.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const J = require("../dist/main/jsonData.js");
const { applyFixes } = require("../dist/main/fixes.js");
const { SUPABASE_URL, SUPABASE_KEY } = require("../dist/main/dbConfig.js");

const token = process.env.SUPABASE_SYNC_TOKEN;
if (!token) throw new Error("SUPABASE_SYNC_TOKEN is not set");

const rpc = async (fn, body) => {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${fn} answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.status === 204 ? null : r.json();
};
const get = async (mode, f) => {
  const r = await fetch(`https://json.tarkov.dev/${mode}/${f}`);
  if (!r.ok) throw new Error(`${mode}/${f} answered ${r.status}`);
  return (await r.json()).data;
};

const fixes = (await rpc("sync_fixes", { p_token: token })) ?? [];
console.log(`${fixes.length} fix(es) enabled`);

for (const mode of ["pve", "regular"]) {
  const [traders, tradersEn, items, itemsEn, maps, mapsEn, tasks, tasksEn, hideout, hideoutEn, crafts, barters] = await Promise.all(
    ["traders", "traders_en", "items", "items_en", "maps", "maps_en", "tasks", "tasks_en", "hideout", "hideout_en", "crafts", "barters"].map((f) => get(mode, f)),
  );
  const fix = (name, data) => applyFixes(name, mode, data, fixes);
  const T = fix("traders", J.buildTraders(traders, tradersEn));
  const I = fix("items", J.buildItems(items.items, itemsEn, T.data));
  const M = fix("maps", J.buildMaps(maps.maps, mapsEn, maps.lootContainers));
  const out = {
    traders: T,
    items: I,
    maps: M,
    tasks: fix("tasks", J.buildTasks(tasks.tasks, tasksEn, I.data, T.data, M.data.maps)),
    hideout: fix("hideout", J.buildHideout(hideout, hideoutEn, I.data, T.data)),
    crafts: fix("crafts", Array.isArray(crafts) ? crafts : Object.values(crafts)),
    barters: fix("barters", J.buildBarters(barters, T.data)),
  };
  if (Object.keys(I.data).length < 1000 || out.tasks.data.length < 100) throw new Error(`${mode}: tarkov.dev data looks incomplete, not saving`);
  for (const [name, { data, applied }] of Object.entries(out)) {
    await rpc("sync_put", { p_token: token, p_mode: mode, p_name: name, p_data: data, p_fixes: applied });
    console.log(`${mode}/${name}: saved (${(JSON.stringify(data).length / 1e6).toFixed(1)} MB, ${applied} fix(es))`);
  }
}
console.log("Sync done.");
