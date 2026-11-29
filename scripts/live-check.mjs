// Runs every query against the live tarkov.dev API and reports errors. Used by the "Live API check"
// workflow (Actions tab), because tarkov.dev can differ from its published schema.
// Run locally with: npm run build && node scripts/live-check.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const q = require("../dist/main/queries.js");

const vars = {
  PRICE_SEARCH: { name: "m855", gameMode: "pve", limit: 3 },
  EXTRACTS: { gameMode: "pve" },
  TASKS: { gameMode: "pve" },
  CRAFTS: { gameMode: "pve" },
  ITEM_NAMES: { ids: ["5449016a4bdc2d6f028b456f"] },
  HIDEOUT: { gameMode: "pve" },
  AMMO: { gameMode: "pve" },
};

let failed = 0;
// Sanity checks: the simplest possible query, with and without gameMode, and as GET.
for (const [label, body] of [
  ["plain", { query: "{ items(name: \"m855\", limit: 1) { name } }" }],
  ["gameMode", { query: "{ items(name: \"m855\", limit: 1, gameMode: pve) { name } }" }],
]) {
  const r = await fetch("https://api.tarkov.dev/graphql", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  console.log(`SANITY ${label}: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
}
const g = await fetch("https://api.tarkov.dev/graphql?query=" + encodeURIComponent("{ items(name: \"m855\", limit: 1) { name } }"));
console.log(`SANITY GET: HTTP ${g.status} ${(await g.text()).slice(0, 300)}`);
for (const [name, query] of Object.entries(q)) {
  const res = await fetch("https://api.tarkov.dev/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables: vars[name] ?? {} }),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  const errors = json?.errors?.map((e) => e.message ?? JSON.stringify(e)) ?? [];
  const data = json?.data ? Object.entries(json.data).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.length : typeof v}`).join(", ") : "no data";
  const ok = res.ok && !errors.length;
  if (!ok) failed++;
  console.log(`${ok ? "OK  " : "FAIL"} ${name} · HTTP ${res.status} · ${data}`);
  for (const e of errors.slice(0, 8)) console.log(`     error: ${e}`);
  if (!res.ok) console.log(`     body: ${text.slice(0, 600)}`);
  if (name === "HIDEOUT" && json?.data?.hideoutStations?.[0]) console.log(`     sample: ${JSON.stringify(json.data.hideoutStations[0]).slice(0, 400)}`);
}
process.exit(failed ? 1 : 0);
