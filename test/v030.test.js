// 0.3.0: data copy guard, flea fee, trader restocks / Goons / scav cooldown, scav raid detection,
// squad needs and keep-or-sell, TarkovTracker sync, new settings. Run with: npm test
const assert = require("assert");
const Module = require("module");
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === "electron" ? { app: { getPath: () => require("os").tmpdir() }, net: {} } : realLoad.call(this, request, ...rest);
};
const { datasetSize, shrankTooMuch } = require("../dist/main/syncGuard.js");
const { buildGame, fleaFee } = require("../dist/main/jsonData.js");
const { RaidParser } = require("../dist/main/logWatcher.js");
const { buildNeeds } = require("../dist/main/squadNeeds.js");
const { keepFlag } = require("../dist/main/keep.js");
const { toPriceItem } = require("../dist/main/tarkovApi.js");
const { TarkovTracker, parseProgress } = require("../dist/main/tarkovTracker.js");
const { normalize, squadCode, DEFAULT_SETTINGS } = require("../dist/main/settings.js");

// ---- Sync guard: a new copy that shrank a lot is refused --------------------------------------
assert.equal(datasetSize([1, 2, 3]), 3);
assert.equal(datasetSize({ maps: { a: 1, b: 2 }, lootContainers: {} }), 2);
assert.equal(datasetSize({ items: { a: 1 }, vendors: [1, 2, 3] }), 1);
assert.equal(datasetSize({ traders: [1, 2], goons: [] }), 2);
assert.equal(datasetSize({ a: 1, b: 2 }), 2);
assert.equal(datasetSize(null), 0);
assert.equal(shrankTooMuch(4000, 3000), true);
assert.equal(shrankTooMuch(4000, 3900), false);
assert.equal(shrankTooMuch(4000, 5000), false);
assert.equal(shrankTooMuch(5, 0), false, "tiny datasets are never held back");

// ---- Flea fee (tarkov.dev / wiki formula) --------------------------------------------------------
const rates = { offerRate: 0.05, requirementRate: 0.05 };
assert.equal(fleaFee(10000, 10000, rates), 1000, "at base price: 5% + 5%");
assert.ok(fleaFee(10000, 20000, rates) > fleaFee(10000, 10000, rates), "pricier listing, bigger fee");
assert.ok(fleaFee(10000, 5000, rates) < fleaFee(10000, 10000, rates));
assert.equal(fleaFee(10000, 10000, rates, 3), 3000);
assert.equal(fleaFee(null, 10000, rates), null);
assert.equal(fleaFee(10000, 0, rates), null);

// ---- Game info: trader restocks, flea rates, scav cooldown, Goons --------------------------------
{
  const g = buildGame(
    { p1: { id: "p1", name: "p1 Nickname", normalizedName: "prapor", resetTime: "2026-11-30T20:00:00.000Z" }, x: { name: "no id" } },
    { "p1 Nickname": "Prapor" },
    { fleaMarket: { sellOfferFeeRate: 0.04, sellRequirementFeeRate: 7, minPlayerLevel: 15 }, settings: { scavCooldownSeconds: 1500 } },
    { maps: { m1: { normalizedName: "customs", name: "m1 Name" } }, goonReports: [{ map: "m1", timestamp: "1700000000000" }, { map: "m1", timestamp: "1700000500000" }, { map: "nope", timestamp: "1" }] },
    { "m1 Name": "Customs" },
  );
  assert.deepEqual(g.traders, [{ name: "Prapor", normalizedName: "prapor", resetTime: "2026-11-30T20:00:00.000Z" }]);
  assert.deepEqual(g.flea, { offerRate: 0.04, requirementRate: 0.05, minLevel: 15 }, "nonsense rates fall back to 5%");
  assert.equal(g.scavCooldownSeconds, 1500);
  assert.deepEqual(g.goons.map((x) => [x.map, x.mapName, x.at]), [["customs", "Customs", 1700000500000], ["customs", "Customs", 1700000000000]]);
  const empty = buildGame(undefined, undefined, undefined, undefined);
  assert.deepEqual(empty, { traders: [], flea: { offerRate: 0.05, requirementRate: 0.05, minLevel: null }, scavCooldownSeconds: null, goons: [] });
}

// ---- Scav raids: the raid was created for a profile that isn't your PMC ---------------------------
{
  const L = (t, m) => `2026-11-28 14:${t} -06:00|0.16.0.1.40000|Info|application|${m}`;
  const pmc = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const scav = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const create = (id) => `TRACE-NetworkGameCreate profileStatus: 'Profileid: ${id}, Status: Busy, RaidMode: Online, Ip: 1.2.3.4, Port: 17000, Location: bigmap, Sid: x, GameMode: deathmatch, shortId: AB12CD'`;
  const p = new RaidParser();
  p.line(L("00:00.000", `SelectedProfile ProfileId:${pmc} AccountId:123`));
  p.line(L("01:00.000", create(scav)));
  assert.equal(p.state.raidType, "scav");
  p.line(L("02:00.000", create(pmc)));
  assert.equal(p.state.raidType, "pmc");
  const unknown = new RaidParser();
  unknown.line(L("01:00.000", create(scav)));
  assert.equal(unknown.state.raidType, null, "no SelectedProfile line yet: don't guess");
}

// ---- Squad needs ------------------------------------------------------------------------------
const item = (id, name) => ({ id, name, shortName: name });
const tasks = [
  { id: "t1", name: "Gunsmith", trader: { name: "Mechanic" }, map: null, objectives: [
    { id: "o1", type: "giveItem", optional: false, maps: [], count: 2, foundInRaid: true, items: [item("gpu", "Graphics card")] },
    { id: "o2", type: "giveItem", optional: false, maps: [], count: 1, items: [item("ledx", "LEDX")] },
    { id: "o3", type: "giveItem", optional: false, maps: [], count: 1, items: Array.from({ length: 20 }, (_, i) => item(`w${i}`, "Weapon")) },
  ] },
  { id: "t2", name: "Done quest", trader: null, map: null, objectives: [{ id: "o4", type: "findItem", optional: false, maps: [], count: 1, items: [item("x", "X")] }] },
];
const stations = [
  { id: "s1", name: "Medstation", normalizedName: "medstation", levels: [
    { id: "s1l1", level: 1, constructionTime: 0, itemRequirements: [{ count: 3, item: item("bandage", "Bandage") }, { count: 5000, item: item("5449016a4bdc2d6f028b456f", "Roubles") }], stationLevelRequirements: [], traderRequirements: [], skillRequirements: [] },
    { id: "s1l2", level: 2, constructionTime: 0, itemRequirements: [{ count: 1, item: item("ledx", "LEDX") }], stationLevelRequirements: [], traderRequirements: [], skillRequirements: [] },
  ] },
];
{
  const progress = { quests: { t2: { status: "finished" } }, tracked: ["t1", "t2", "missing"], done: ["o2"], hideout: { s1: 1 } };
  const n = buildNeeds(progress, tasks, stations);
  assert.deepEqual(n.quests, ["Gunsmith"]);
  assert.deepEqual(n.items, [
    { id: "gpu", name: "Graphics card", count: 2, fir: true, for: "Gunsmith" },
    { id: "ledx", name: "LEDX", count: 1, fir: false, for: "Medstation 2" },
  ]);
  const noHideout = buildNeeds({ ...progress, hideout: {} }, tasks, stations);
  assert.equal(noHideout.items.length, 1, "hideout needs only once you've set your levels");
  const many = buildNeeds({ quests: {}, tracked: Array.from({ length: 60 }, () => "t1"), done: [], hideout: {} }, tasks, stations);
  assert.ok(many.quests.length <= 40 && many.items.length <= 150);
}

// ---- Keep or sell: a squadmate's need counts as keep -----------------------------------------------
{
  const ctx = { tracked: [], quests: {}, doneSteps: [], hideout: {} };
  const alone = keepFlag("bandage", [], [], ctx);
  assert.equal(alone.verdict, "sell");
  const squad = [{ name: "Sam", needs: { quests: [], items: [{ id: "bandage", name: "Bandage", count: 3, fir: false, for: "Medstation 1" }] } }];
  const k = keepFlag("bandage", [], [], ctx, squad);
  assert.equal(k.verdict, "keep");
  assert.deepEqual(k.reasons, [{ kind: "squad", text: "Sam: Medstation 1", count: 3, fir: false }]);
  assert.equal(k.total, 3);
}

// ---- Price check: best place to sell counts the flea fee ---------------------------------------
{
  const raw = (basePrice) => ({
    id: "i", name: "Thing", shortName: "T", width: 1, height: 1, iconLink: null, avg24hPrice: 30000, lastLowPrice: 30000, basePrice, updated: null,
    sellFor: [{ priceRUB: 25000, vendor: { name: "Therapist", normalizedName: "therapist" } }], usedInTasks: [],
  });
  const noFee = toPriceItem(raw(null), rates);
  assert.equal(noFee.fleaFee, null);
  assert.equal(noFee.bestPlace, "flea");
  // Listing far above base price costs more than the flea pays over the trader.
  const withFee = toPriceItem(raw(3000), rates);
  assert.ok(withFee.fleaFee > 5000, `fee ${withFee.fleaFee}`);
  assert.equal(withFee.bestPlace, "trader");
  assert.equal(withFee.bestPlaceMargin, Math.abs(30000 - withFee.fleaFee - 25000));
}

// ---- TarkovTracker ----------------------------------------------------------------------------
{
  const pr = parseProgress(
    { data: {
      tasksProgress: [{ id: "t1", complete: true }, { id: "t2", complete: true, failed: true }, { id: "t3", complete: false }, { nope: 1 }],
      taskObjectivesProgress: [{ id: "o1", complete: true }, { id: "o2", complete: false }],
      hideoutModulesProgress: [{ id: "s1l1", complete: true }, { id: "s1l2", complete: true }, { id: "unknown", complete: true }],
    } },
    stations,
  );
  assert.deepEqual(pr, { finished: ["t1"], steps: ["o1"], hideout: { s1: 2 } });
  assert.deepEqual(parseProgress("junk", stations), { finished: [], steps: [], hideout: {} });
}
(async () => {
  const calls = [];
  let answer = 429;
  const tt = new TarkovTracker({
    token: (m) => (m === "pve" ? "PVE_abcdefgh" : ""),
    version: "0.3.0",
    wait: async () => undefined,
    fetch: async (url, init) => {
      calls.push({ url, init });
      const status = answer;
      answer = 200;
      return { ok: status < 300, status, headers: { get: () => "1" }, json: async () => ({ data: {} }) };
    },
  });
  tt.quest("regular", "t1", "finished");
  assert.equal(calls.length, 0, "no PVP token: nothing sent");
  tt.quest("pve", "t1", "finished");
  tt.step("pve", "o1", false);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.length, 3, "retried once after 429, then the step");
  assert.equal(calls[0].url, "https://api.tarkovtracker.org/progress/task/t1");
  assert.equal(calls[1].url, calls[0].url);
  assert.deepEqual(JSON.parse(calls[1].init.body), { state: "completed" });
  assert.equal(calls[1].init.headers.Authorization, "Bearer PVE_abcdefgh");
  assert.equal(calls[1].init.headers["User-Agent"], "TarkovPVEOverlay/0.3.0");
  assert.equal(calls[2].url, "https://api.tarkovtracker.org/progress/task/objective/o1");
  assert.deepEqual(JSON.parse(calls[2].init.body), { state: "uncompleted" });
  answer = 401;
  await assert.rejects(tt.read("pve", stations), /token/);

  // ---- Settings -------------------------------------------------------------------------------
  assert.equal(squadCode("abcd efgh jkmn"), "ABCD-EFGH-JKMN");
  assert.equal(squadCode("ABCD-EFGH-JKL1"), null, "1, 0, I and O are never in a code");
  assert.equal(squadCode(42), null);
  const s = normalize({
    squad: { name: "  Sam  ", code: "abcd-efgh-jkmn" },
    tarkovTracker: { pve: "PVE_abcdefgh123", regular: "PVE_wrongmode1" },
    alerts: { volume: 3, scavCooldownMin: -4, matchFound: "yes" },
    minimap: { trail: false },
  });
  assert.equal(s.squad.code, "ABCD-EFGH-JKMN");
  assert.equal(s.tarkovTracker.pve, "PVE_abcdefgh123");
  assert.equal(s.tarkovTracker.regular, "", "a PVE token in the PVP field is refused");
  assert.equal(s.alerts.volume, 1);
  assert.equal(s.alerts.scavCooldownMin, 0);
  assert.equal(s.alerts.matchFound, DEFAULT_SETTINGS.alerts.matchFound);
  assert.equal(s.minimap.trail, false);
  assert.equal(normalize({ squad: { code: "" } }).squad.code, null, "clearing the code leaves the squad");

  console.log("0.3.0 features: all assertions passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
