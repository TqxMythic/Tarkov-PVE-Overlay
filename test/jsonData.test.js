// tarkov.dev JSON files → overlay shapes, with small copies of the real file formats.
// Run with: npm test
const assert = require("assert");
const J = require("../dist/main/jsonData.js");
const { toQuest } = require("../dist/main/quests.js");
const { bestCrafts, hideoutPlan } = require("../dist/main/between.js");
const { toPriceItem, withExtras, toAmmoRows } = require("../dist/main/tarkovApi.js");

const traders = { p1: { id: "p1", name: "p1 Nickname", normalizedName: "prapor" }, t1: { id: "t1", name: "t1 Nickname", normalizedName: "therapist" } };
const T = J.buildTraders(traders, { "p1 Nickname": "Prapor", "t1 Nickname": "Therapist" });
assert.equal(T.p1.name, "Prapor");

const item = (id, extra = {}) => ({ id, name: `${id} Name`, shortName: `${id} ShortName`, normalizedName: id, width: 1, height: 1, types: [], sellToTrader: [], buyFromTrader: [], ...extra });
const items = {
  gpu: item("gpu", { width: 2, avg24hPrice: 400000, lastLowPrice: 390000, sellToTrader: [{ trader: "t1", price: 100000, priceRUB: 100000 }] }),
  ammo: item("ammo", { avg24hPrice: 1000, properties: { propertiesType: "ItemPropertiesAmmo", caliber: "Caliber556x45NATO", damage: 49, penetrationPower: 44, armorDamage: 47, fragmentationChance: 0.44, projectileCount: 1, initialSpeed: 945, tracer: false } }),
  wires: item("wires", { avg24hPrice: 9000, buyFromTrader: [{ trader: "p1", priceRUB: 8000 }] }),
  key: item("key"),
  rub: item("rub"),
};
const en = { "gpu Name": "Graphics card", "gpu ShortName": "GPU", "ammo Name": "5.56x45mm M855A1", "ammo ShortName": "M855A1", "wires Name": "Bundle of wires", "wires ShortName": "Wires", "key Name": "Dorm room 114 key", "key ShortName": "114", "rub Name": "Roubles", "rub ShortName": "RUB" };
const I = J.buildItems(items, en, T);
assert.equal(I.gpu.name, "Graphics card");
assert.deepEqual(I.gpu.sellFor.map((s) => [s.vendor.name, s.priceRUB]), [["Therapist", 100000], ["Flea Market", 400000]]);
assert.equal(I.wires.buyFor[0].priceRUB, 8000);
assert.equal(I.ammo.properties.penetrationPower, 44);
assert.equal(I.gpu.properties, null);

const M = J.buildMaps({ m1: { id: "m1", name: "m1 Name", normalizedName: "customs", extracts: [{ name: "ex_rail", faction: "pmc", position: { x: 1, y: 0, z: 2 } }, { name: "nopos" }] } }, { "m1 Name": "Customs", ex_rail: "Railroad" });

// Boss spawns: zone middle from the boss's positions, else from the map's spawn points; PMCs and raiders are left out.
const bossMap = {
  normalizedName: "customs",
  spawns: [{ zoneName: "ZoneDorm", position: { x: 10, z: 20 } }, { zoneName: "ZoneDorm", position: { x: 30, z: 40 } }],
  bosses: [
    { mob: "bossBully", spawnChance: 0.75, spawnLocations: [
      { name: "ZoneDorm", spawnKey: "ZoneDorm", positions: [] },
      { name: "ZoneScavBase", spawnKey: "ZoneScavBase", positions: [{ x: 0, z: 0 }, { x: 4, z: 2 }] },
      { name: "ZoneNowhere", spawnKey: "ZoneNowhere", positions: [] },
    ] },
    { mob: "pmcBEAR", spawnChance: 1, spawnLocations: [{ name: "ZoneDorm", spawnKey: "ZoneDorm", positions: [{ x: 1, z: 1 }] }] },
    { mob: "sectantPriest", spawnChance: 0.3, spawnLocations: [{ name: "ZoneScavBase", spawnKey: "ZoneScavBase", positions: [{ x: 2, z: 1 }] }] },
  ],
};
const BS = J.buildBosses(bossMap, { bossBully: "Reshala", ZoneScavBase: "Stronghold", sectantPriest: "Cultist Priest" });
assert.equal(BS.length, 3);
assert.deepEqual(BS[0], { name: "Reshala", chance: 0.75, zone: "ZoneDorm", x: 20, z: 30 });
assert.deepEqual(BS[1], { name: "Reshala", chance: 0.75, zone: "Stronghold", x: 2, z: 1 });
assert.equal(BS[2].name, "Cultist Priest");
assert.deepEqual(J.buildMaps({ m: { id: "m", name: "x", ...bossMap } }, {}).bosses.customs.length, 3);

// Minefields: outlines from hazards of type minefield; duplicates and other hazards dropped.
const field = { hazardType: "minefield", position: { x: 5, z: 6 }, outline: [{ x: 0, z: 0 }, { x: 10.04, z: 0 }, { x: 10, z: 12 }] };
const MN = J.buildMines({ hazards: [field, field, { hazardType: "sniper", outline: field.outline }, { hazardType: "minefield", outline: [{ x: 1, z: 1 }] }] });
assert.deepEqual(MN, [{ x: 5, z: 6, outline: [[0, 0], [10, 0], [10, 12]] }]);
assert.equal(J.buildSnipers({ hazards: [field, { hazardType: "sniper", outline: field.outline }] }).length, 1);
// A zone with spots on both sides of the map gets a marker on each side, not one in between.
const split = J.buildBosses({ bosses: [{ mob: "bossKnight", spawnChance: 0.3, spawnLocations: [{ name: "Z", spawnKey: "Z", positions: [{ x: 450, z: 100 }, { x: 460, z: 120 }, { x: -580, z: 110 }] }] }] }, {});
assert.deepEqual(split.map((b) => [b.x, b.z]), [[455, 110], [-580, 110]]);

// Loot spots: only the container kinds worth showing, names translated; locks keep their key id.
const lootMap = { lootContainers: [
  { lootContainer: "c-safe", position: { x: 1.04, z: 2 } }, { lootContainer: "c-safe", position: { x: 1.04, z: 2 } },
  { lootContainer: "c-bag", position: { x: 5, z: 5 } }, { lootContainer: "c-pc", position: { x: 3, z: 4 } } ],
  locks: [{ key: "k1", lockType: "door", position: { x: 7, z: 8 } }, { key: null, position: { x: 1, z: 1 } }] };
const LT = J.buildLoot(lootMap, { s: { id: "c-safe", name: "c-safe Name", normalizedName: "safe" }, b: { id: "c-bag", name: "x", normalizedName: "duffle-bag" }, p: { id: "c-pc", name: "c-pc Name", normalizedName: "pc-block" } }, { "c-safe Name": "Safe", "c-pc Name": "PC block" });
assert.deepEqual(LT, [{ kind: "safe", name: "Safe", x: 1, z: 2 }, { kind: "pc", name: "PC block", x: 3, z: 4 }]);
assert.deepEqual(J.buildLocks(lootMap), [{ keyId: "k1", lockType: "door", x: 7, z: 8 }]);

// Keep or sell
{
  const { keepFlag } = require("../dist/main/keep.js");
  const tasksK = [
    { id: "t1", name: "Tracked one", kappaRequired: false, objectives: [{ id: "o1", type: "giveItem", count: 2, foundInRaid: true, items: [{ id: "gpu" }] }] },
    { id: "t2", name: "Kappa one", kappaRequired: true, objectives: [{ id: "o2", type: "giveItem", count: 1, items: [{ id: "gpu" }] }] },
    { id: "t3", name: "Other one", kappaRequired: false, objectives: [{ id: "o3", type: "findItem", count: 1, items: [{ id: "gpu" }] }] },
    { id: "t4", name: "Done one", kappaRequired: true, objectives: [{ id: "o4", type: "giveItem", count: 5, items: [{ id: "gpu" }] }] },
  ];
  const st = [{ id: "s1", name: "Bitcoin farm", levels: [{ level: 1, itemRequirements: [{ count: 3, item: { id: "gpu" } }] }, { level: 2, itemRequirements: [{ count: 4, item: { id: "gpu" } }] }] }];
  const k1 = keepFlag("gpu", tasksK, st, { tracked: ["t1"], quests: { t4: "finished" }, doneSteps: [], hideout: { s1: 1 } });
  assert.equal(k1.verdict, "keep");
  assert.deepEqual(k1.reasons.map((r) => [r.kind, r.text, r.count]), [["tracked", "Tracked one", 2], ["hideout", "Bitcoin farm 2", 4], ["kappa", "Kappa one", 1], ["quest", "Other one", 1]]);
  assert.equal(k1.total, 7);
  const k2 = keepFlag("gpu", tasksK.slice(2, 3), [], { tracked: [], quests: {}, doneSteps: [], hideout: {} });
  assert.equal(k2.verdict, "maybe");
  assert.equal(keepFlag("gpu", tasksK, [], { tracked: ["t1"], quests: { t2: "finished", t3: "failed", t4: "finished" }, doneSteps: ["o1"], hideout: {} }).verdict, "sell");
  console.log("keep or sell: all assertions passed");
}
assert.deepEqual(M.maps.m1, { name: "Customs", normalizedName: "customs" });
assert.deepEqual(M.extracts.customs, [{ name: "Railroad", faction: "pmc", x: 1, z: 2 }]);

const tasks = {
  q1: { id: "q1", name: "q1 name", trader: "t1", map: "m1", minPlayerLevel: 5, kappaRequired: false, wikiLink: "https://escapefromtarkov.fandom.com/wiki/X",
    objectives: [
      { id: "o1", description: "o1", type: "findQuestItem", optional: false, maps: ["m1"], requiredKeys: [["key"]], possibleLocations: [{ map: "m1", positions: [{ x: 10, y: 0, z: 20 }] }] },
      { id: "o2", description: "o2", type: "giveItem", optional: false, maps: [], count: 2, foundInRaid: true, items: ["gpu"] },
      { id: "o3", description: "o3", type: "visit", optional: true, maps: ["m1"], zones: [{ map: "m1", position: { x: 5, y: 0, z: 5 } }] },
    ] },
};
const Q = J.buildTasks(tasks, { "q1 name": "Health Care Privacy - Part 2", o1: "Obtain the journal", o2: "Hand over 2 GPUs", o3: "Visit the dorms" }, I, T, M.maps);
const quest = toQuest(Q[0], "started", true, new Set());
assert.equal(quest.name, "Health Care Privacy - Part 2");
assert.equal(quest.trader, "Therapist");
assert.deepEqual(quest.mapKeys, ["customs"]);
assert.deepEqual(quest.steps.map((s) => s.text), ["Obtain the journal", "Hand over 2 GPUs", "Visit the dorms"]);
assert.deepEqual(quest.steps[0].keys, [["114"]]);
assert.deepEqual(quest.steps[0].spots, [{ mapKey: "customs", x: 10, z: 20 }]);
assert.equal(quest.steps[1].fir, true);
assert.deepEqual(quest.steps[2].spots, [{ mapKey: "customs", x: 5, z: 5 }]);

const hideout = {
  s1: { id: "s1", name: "hideout_area_2_name", normalizedName: "workbench", levels: [
    { level: 1, constructionTime: 3600, itemRequirements: [{ item: "wires", count: 3 }, { item: "rub", count: 50000 }], stationLevelRequirements: [], traderRequirements: [{ trader: "p1", requirementType: "level", value: 2 }], skillRequirements: [{ skill: "HideoutManagement", level: 2 }] },
  ] },
  s2: { id: "s2", name: "hideout_area_3_name", normalizedName: "lavatory", levels: [
    { level: 1, constructionTime: 0, itemRequirements: [], stationLevelRequirements: [{ station: "s1", level: 1 }], traderRequirements: [], skillRequirements: [] },
  ] },
};
const S = J.buildHideout(hideout, { hideout_area_2_name: "Workbench", hideout_area_3_name: "Lavatory" }, I, T);
assert.deepEqual(S.map((s) => s.name), ["Workbench", "Lavatory"]);
const plan = hideoutPlan(S, {});
assert.equal(plan.next[0].station, "Workbench");
assert.deepEqual(plan.next[0].items, [{ name: "Wires", count: 3 }]);
assert.deepEqual(plan.next[0].traders, ["Prapor LL2"]);
assert.deepEqual(plan.next[0].skills, ["Hideout Management 2"]);
assert.deepEqual(plan.blocked, [{ station: "Lavatory", level: 1, needs: ["Workbench 1"] }]);

const C = J.buildCrafts([
  { id: "c1", station: "s1", level: 1, duration: 3600, requiredItems: [{ item: "wires", count: 2 }, { item: "key", count: 1, attributes: { tool: true } }], productItem: { item: "gpu", count: 1 } },
  { id: "c2", station: "s1", level: 1, duration: 60, requiredItems: [{ item: "missing", count: 1 }], productItem: { item: "gpu", count: 1 } },
], I, S);
assert.equal(C.length, 1, "crafts with unknown items are skipped");
const best = bestCrafts(C, 5);
assert.equal(best[0].station, "Workbench 1");
assert.equal(best[0].profit, 400000 - 2 * 8000, "tool isn't counted, wires bought from the trader");

const B = J.buildBarters([{ id: "b1", trader: "p1", taskUnlock: "q1", minTraderLevel: 3, requiredItems: [{ item: "wires", count: 1 }], offeredItem: { item: "ammo", count: 30 } }], T);
assert.deepEqual(B[0], { id: "b1", trader: "Prapor", level: 3, taskUnlock: "q1", required: [{ id: "wires", count: 1 }], offered: { id: "ammo", count: 30 } });

const hits = J.searchItems(I, "m855");
assert.equal(hits[0].id, "ammo");
assert.equal(J.searchItems(I, "gpu")[0].id, "gpu");
assert.equal(J.searchItems(I, "x").length, 0);
const pi = toPriceItem(withExtras(I.ammo, I, B, Q));
assert.equal(pi.ammo.caliber, "5.56x45");
assert.equal(pi.barters[0].trader, "Prapor");
assert.equal(pi.barters[0].unlock, "Health Care Privacy - Part 2");
assert.equal(pi.barters[0].cost, 8000);
assert.equal(pi.barters[0].value, 30000);
const gp = toPriceItem(withExtras(I.gpu, I, B, Q));
assert.deepEqual(gp.questNames, ["Health Care Privacy - Part 2"]);
assert.equal(gp.bestTrader.name, "Therapist");
assert.equal(J.buildAmmo(I).length, 1);
const rows = toAmmoRows(J.buildAmmo(I));
assert.deepEqual(rows[0], { id: "ammo", name: "M855A1", fullName: "5.56x45mm M855A1", caliber: "5.56x45", damage: 49, pellets: 1, pen: 44, armorDamage: 47, frag: 44, speed: 945, tracer: false, price: 1000 });

// The hourly price table: round-trips the prices, keeps everything else from the item index.
{
  const P = J.buildPrices(I);
  assert.ok(P.vendors.length <= 3, "vendors listed once");
  const back = J.applyPrices(I, P);
  for (const id of Object.keys(I)) {
    assert.deepEqual(back[id].sellFor, I[id].sellFor, `${id} sellFor`);
    assert.deepEqual(back[id].buyFor, I[id].buyFor, `${id} buyFor`);
    assert.equal(back[id].avg24hPrice, I[id].avg24hPrice);
    assert.equal(back[id].name, I[id].name);
  }
  const newer = J.applyPrices(I, { vendors: P.vendors, items: { gpu: [500000, 480000, "2026-12-01", [], []] } });
  assert.equal(newer.gpu.avg24hPrice, 500000);
  assert.deepEqual(newer.gpu.sellFor, []);
  assert.strictEqual(newer.wires, I.wires, "items without a price row are kept as they were");
  assert.ok(JSON.stringify(P).length < JSON.stringify(I).length / 2, "much smaller than the item index");
}

console.log("jsonData: tarkov.dev JSON files build every panel's data");
