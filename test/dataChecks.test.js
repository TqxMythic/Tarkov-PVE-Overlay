// 0.3.2 accuracy checks: change watch, price spike guard, wiki compare, patch note. Run with: npm test
const assert = require("assert");
const Module = require("module");
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === "electron" ? { app: { getPath: () => require("os").tmpdir() }, net: {} } : realLoad.call(this, request, ...rest);
};
const { taskDigest, hideoutDigest, lockDigest, diffDigest, guardPrices, parseWikiQuest, compareWikiQuest } = require("../dist/main/dataChecks.js");
const { buildPrices } = require("../dist/main/jsonData.js");
const { recentPatch } = require("../dist/main/between.js");
const { normalize, DEFAULT_SETTINGS } = require("../dist/main/settings.js");

// ---- Change watch ----------------------------------------------------------------------------------
const salewa = { id: "s1", name: "Salewa first aid kit", shortName: "Salewa" };
const task = (over = {}) => ({
  id: "t1", name: "Shortage", minPlayerLevel: 1, trader: { name: "Therapist" }, kappaRequired: true, map: null,
  objectives: [
    { id: "o1", type: "findItem", optional: false, maps: [], count: 3, foundInRaid: true, items: [salewa] },
    { id: "o2", type: "giveItem", optional: false, maps: [], count: 3, foundInRaid: true, items: [salewa] },
  ],
  ...over,
});
{
  const a = taskDigest([task()]);
  assert.equal(a.t1.name, "Shortage");
  assert.equal(a.t1.f.items, "3× Salewa first aid kit (FIR); 3× Salewa first aid kit (FIR)");
  assert.deepEqual(diffDigest("tasks", null, a), [], "first run lists nothing");
  assert.deepEqual(diffDigest("tasks", a, a), [], "no change, nothing listed");
  const b = taskDigest([task({ minPlayerLevel: 5, trader: { name: "Skier" } }), task({ id: "t2", name: "New one" })]);
  const d = diffDigest("tasks", a, b);
  assert.equal(d.length, 2);
  assert.equal(d[0].change, "level: 1 → 5 | trader: Therapist → Skier");
  assert.equal(d[1].change, "new");
  const gone = diffDigest("tasks", b, a);
  assert.ok(gone.some((c) => c.target === "t2" && c.change === "gone"));
  // Too many changes: capped with a summary line.
  const many = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`x${i}`, { name: `X${i}`, f: { a: "1" } }]));
  const many2 = Object.fromEntries(Object.entries(many).map(([k, v]) => [k, { ...v, f: { a: "2" } }]));
  const capped = diffDigest("tasks", many, many2, 4);
  assert.equal(capped.length, 5);
  assert.match(capped[4].change, /6 more changes/);
}
{
  const st = [{ id: "med", name: "Medstation", normalizedName: "medstation", levels: [
    { level: 1, constructionTime: 0, itemRequirements: [{ count: 2, item: salewa }], stationLevelRequirements: [], traderRequirements: [{ value: 2, requirementType: "loyaltyLevel", trader: { name: "Therapist" } }], skillRequirements: [] },
  ] }];
  const h = hideoutDigest(st);
  assert.deepEqual(h["med/1"], { name: "Medstation 1", f: { items: "2× Salewa first aid kit", stations: "none", traders: "Therapist 2" } });
  const locks = lockDigest({ customs: [{ keyId: "k1" }, { keyId: "k1" }], factory: [{ keyId: "k1" }] }, { k1: { name: "Dorm room 314 marked key" } });
  assert.equal(locks.k1.f.locks, "customs ×2, factory ×1");
  const lost = diffDigest("locks", locks, {});
  assert.equal(lost[0].change, "gone", "a key that no longer opens anything is listed");
}

// ---- Price spike guard ---------------------------------------------------------------------------
{
  const flea = { name: "Flea Market", normalizedName: "flea-market" };
  const therapist = { name: "Therapist", normalizedName: "therapist" };
  const item = (avg, low) => ({ id: "s1", name: "Salewa", shortName: "Salewa", normalizedName: "salewa", width: 1, height: 2, iconLink: null, avg24hPrice: avg, lastLowPrice: low, updated: null, types: [], properties: null,
    sellFor: [{ priceRUB: 9000, vendor: therapist }, { priceRUB: avg, vendor: flea }], buyFor: [{ priceRUB: low, vendor: flea }] });
  const old = buildPrices({ s1: item(20000, 19000) });
  // Normal move: used as is.
  let g = guardPrices({ s1: item(30000, 29000) }, old, {}, 1000);
  assert.equal(g.held.length, 0);
  assert.equal(g.items.s1.avg24hPrice, 30000);
  // 10x spike: held at the old price, remembered.
  g = guardPrices({ s1: item(200000, 190000) }, old, {}, 1000);
  assert.equal(g.held.length, 1);
  assert.equal(g.items.s1.avg24hPrice, 20000);
  assert.equal(g.items.s1.lastLowPrice, 19000);
  assert.equal(g.items.s1.sellFor.find((p) => p.vendor.normalizedName === "flea-market").priceRUB, 20000);
  assert.equal(g.items.s1.sellFor[0].priceRUB, 9000, "trader prices untouched");
  assert.deepEqual(g.suspects.s1, { price: 200000, since: 1000 });
  // Next sync sees the same new price: accepted.
  const g2 = guardPrices({ s1: item(210000, 200000) }, buildPrices(g.items), g.suspects, 2000);
  assert.equal(g2.held.length, 0);
  assert.equal(g2.items.s1.avg24hPrice, 210000);
  // Next sync sees something else again: still held, but not forever.
  const g3 = guardPrices({ s1: item(900000, 900000) }, buildPrices(g.items), g.suspects, 2000);
  assert.equal(g3.held.length, 1);
  assert.equal(g3.suspects.s1.since, 1000);
  const g4 = guardPrices({ s1: item(900000, 900000) }, buildPrices(g.items), g.suspects, 1000 + 7 * 3600_000);
  assert.equal(g4.held.length, 0, "accepted after 6 hours");
  // Cheap items aren't held; no old table: nothing held.
  assert.equal(guardPrices({ s1: item(1500, 1500) }, buildPrices({ s1: item(100, 100) }), {}).held.length, 0);
  assert.equal(guardPrices({ s1: item(200000, 1) }, null, {}).held.length, 0);
}

// ---- Wiki compare --------------------------------------------------------------------------------
{
  const text = `{{Infobox quest
|given by        =[[Therapist]]
|LL requirement  =1
}}
==Dialogue==
* Find 9 [[Bandage]] (not an objective)
==Objectives==
* Find 3 [[Salewa first aid kit]] [[Found in raid|<font color="red">in raid</font>]]
* Hand over the 3 [[Salewa first aid kit|first aid kits]]
* Eliminate 5 [[Scavs]] on [[Woods]]

==Rewards==
* Find 7 [[Nope]]`;
  const w = parseWikiQuest(text);
  assert.equal(w.giver, "Therapist");
  assert.deepEqual(w.items, [{ verb: "find", count: 3, name: "Salewa first aid kit", fir: true }]);
  assert.deepEqual(w.kills, [5]);
  assert.deepEqual(compareWikiQuest(w, task()), [], "agrees");
  const off = compareWikiQuest(w, task({
    trader: { name: "Prapor" },
    objectives: [
      { id: "o1", type: "findItem", optional: false, maps: [], count: 2, foundInRaid: false, items: [salewa] },
      { id: "o3", type: "shoot", optional: false, maps: [], count: 10, items: [] },
    ],
  }));
  assert.deepEqual(off, [
    "wiki: given by Therapist, we have Prapor",
    "wiki: find 3× Salewa first aid kit, we have 2×",
    "wiki: eliminate 5, we have 10",
  ]);
  const fir = compareWikiQuest(w, task({ objectives: [{ id: "o1", type: "findItem", optional: false, maps: [], count: 3, foundInRaid: false, items: [salewa] }] }));
  assert.deepEqual(fir, ["wiki: Salewa first aid kit must be found in raid, we don't say so"]);
  assert.deepEqual(compareWikiQuest(parseWikiQuest("no infobox here"), task()), [], "nothing to compare, nothing listed");
}

// ---- Patch note in the between-raid panels ----------------------------------------------------------
{
  const now = Date.parse("2026-11-30T12:00:00Z");
  assert.deepEqual(recentPatch({ title: "Patch 1.3.5.0", url: "x", at: now - 3600_000 }, now), { title: "Patch 1.3.5.0", at: now - 3600_000 });
  assert.equal(recentPatch({ title: "Patch 1.3.5.0", url: "x", at: now - 3 * 86400_000 }, now), null, "older than 2 days");
  assert.equal(recentPatch(null, now), null);
  assert.equal(recentPatch(undefined, now), null);
  assert.equal(DEFAULT_SETTINGS.show.patchNotice, true);
  assert.equal(normalize({ show: { patchNotice: false } }).show.patchNotice, false);
  assert.equal(normalize({}).show.patchNotice, true);
}

console.log("dataChecks tests passed");
