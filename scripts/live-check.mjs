// Downloads tarkov.dev's JSON files and runs the overlay's builders on them, so a format change
// shows up here instead of in the app. Used by the "Live data check" workflow (Actions tab).
// Run locally with: npm run build && node scripts/live-check.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const J = require("../dist/main/jsonData.js");
const { toQuest } = require("../dist/main/quests.js");
const { bestCrafts, hideoutPlan } = require("../dist/main/between.js");
const { toPriceItem, withExtras } = require("../dist/main/tarkovApi.js");

let failed = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) failed++;
};
const get = async (mode, f) => {
  const r = await fetch(`https://json.tarkov.dev/${mode}/${f}`);
  if (!r.ok) throw new Error(`${mode}/${f} answered ${r.status}`);
  return (await r.json()).data;
};

for (const mode of ["pve", "regular"]) {
  console.log(`\n== ${mode}`);
  const [traders, tradersEn, items, itemsEn, maps, mapsEn, tasks, tasksEn, hideout, hideoutEn, crafts, barters] = await Promise.all(
    ["traders", "traders_en", "items", "items_en", "maps", "maps_en", "tasks", "tasks_en", "hideout", "hideout_en", "crafts", "barters"].map((f) => get(mode, f)),
  );
  const T = J.buildTraders(traders, tradersEn);
  check("traders", Object.values(T).some((t) => t.name === "Prapor"), Object.values(T).map((t) => t.name).join(", "));
  const I = J.buildItems(items.items, itemsEn, T);
  const gpu = I["57347ca924597744596b4e71"];
  check("items", Object.keys(I).length > 3000 && gpu?.name === "Graphics card", `${Object.keys(I).length} items, GPU flea ${gpu?.avg24hPrice}, sells ${JSON.stringify(gpu?.sellFor.slice(0, 2))}`);
  const M = J.buildMaps(maps.maps, mapsEn, maps.lootContainers);
  check("maps + extracts", (M.extracts.customs ?? []).length > 5, `${Object.keys(M.maps).length} maps, customs: ${(M.extracts.customs ?? []).slice(0, 3).map((e) => e.name).join(", ")}`);
  const Q = J.buildTasks(tasks.tasks, tasksEn, I, T, M.maps);
  const hcp = Q.find((t) => t.name === "Health Care Privacy - Part 2");
  check("tasks", Q.length > 200 && !!hcp, `${Q.length} tasks`);
  if (hcp) {
    const q = toQuest(hcp, "started", true, new Set());
    check("quest steps readable", q.steps.every((s) => s.text && !/^[0-9a-f]{24}$/.test(s.text)), JSON.stringify(q.steps.map((s) => [s.text, s.keys, s.spots.length])));
  }
  const S = J.buildHideout(hideout, hideoutEn, I, T);
  check("hideout", S.length > 15 && S.every((s) => s.name && !s.name.startsWith("hideout_")), S.map((s) => s.name).join(", "));
  const plan = hideoutPlan(S, {});
  check("hideout plan", plan.next.length > 0, JSON.stringify(plan.next.slice(0, 2)));
  const C = J.buildCrafts(crafts, I, S);
  const best = bestCrafts(C, 3);
  check("crafts", C.length > 100 && best.length > 0, `${C.length} crafts, best: ${JSON.stringify(best)}`);
  const B = J.buildBarters(barters, T);
  check("barters", B.length > 300, `${B.length}`);
  const hits = J.searchItems(I, "m855a1");
  const pi = hits[0] && toPriceItem(withExtras(hits[0], I, B, Q));
  check("price search", pi?.shortName === "M855A1" && !!pi.ammo, JSON.stringify({ name: pi?.name, flea: pi?.fleaPrice, trader: pi?.bestTrader, ammo: pi?.ammo?.caliber, barters: pi?.barters?.length }));
  const G = J.buildGame(traders, tradersEn, { fleaMarket: items.fleaMarket, settings: items.settings }, maps, mapsEn);
  check("game info", G.traders.some((t) => t.resetTime) && G.flea.offerRate > 0 && (G.scavCooldownSeconds ?? 0) > 0,
    JSON.stringify({ restocks: G.traders.slice(0, 2), flea: G.flea, scav: G.scavCooldownSeconds, goons: G.goons.slice(0, 2) }));
  const fee = pi && J.fleaFee(I[pi.id]?.basePrice, pi.fleaPrice, G.flea);
  check("flea fee", fee == null || fee > 0, `M855A1 fee ${fee}`);
  const ammo = J.buildAmmo(I);
  check("ammo", ammo.length > 100, `${ammo.length} rounds`);
}

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll live data checks passed.");
