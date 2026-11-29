// Price check extras: ammo stats, same-caliber list and barters. Run with: npm test
const assert = require("assert");
const { toPriceItem, sameCaliber, caliberName } = require("../dist/main/tarkovApi.js");

const base = { id: "x", name: "X", shortName: "X", width: 1, height: 1, iconLink: null, avg24hPrice: 1000, lastLowPrice: null, updated: null, sellFor: [], usedInTasks: [] };
const buck = toPriceItem({ ...base, properties: { caliber: "Caliber12g", damage: 37, penetrationPower: 2, armorDamage: 25, fragmentationChance: 0, projectileCount: 8, initialSpeed: 415, tracer: false } });
assert.equal(buck.ammo.caliber, "12ga");
assert.equal(buck.ammo.totalDamage, 296, "8 pellets");
assert.equal(buck.ammo.goodVsClass, 0);
assert.equal(toPriceItem({ ...base, properties: { caliber: "Caliber762x54R", damage: 75, penetrationPower: 64 } }).ammo.goodVsClass, 6);
assert.equal(toPriceItem(base).ammo, null, "not ammo");
assert.equal(toPriceItem({ ...base, properties: {} }).ammo, null, "non-ammo properties");
assert.equal(caliberName("CaliberNew99x99"), "New99x99");

const rows = sameCaliber(
  Array.from({ length: 9 }, (_, i) => ({ caliber: "Caliber545x39", damage: 40, penetrationPower: 60 - i * 5, armorDamage: 40, projectileCount: 1,
    item: { id: `a${i}`, name: `A${i}`, shortName: `A${i}`, avg24hPrice: 100, lastLowPrice: null, buyFor: [] } })),
  "5.45x39", "a8", 4);
assert.deepEqual(rows.map((r) => r.id), ["a0", "a1", "a2", "a8"], "searched round stays in the list");

const it = (id, price) => ({ id, shortName: id, avg24hPrice: price, lastLowPrice: null, buyFor: [], sellFor: [{ priceRUB: price }] });
const item = toPriceItem({ ...base, avg24hPrice: 50000,
  bartersFor: [
    { level: 2, trader: { name: "Jaeger" }, taskUnlock: null, requiredItems: [{ count: 2, item: it("Wires", 10000) }], rewardItems: [{ count: 1, item: { id: "x", shortName: "X" } }] },
    { level: 1, trader: { name: "Prapor" }, taskUnlock: { name: "Debut" }, requiredItems: [{ count: 1, item: it("GPU", 300000) }], rewardItems: [{ count: 1, item: { id: "x", shortName: "X" } }] },
  ],
  bartersUsing: [{ level: 1, trader: { name: "Therapist" }, taskUnlock: null, requiredItems: [{ count: 3, item: it("x", 1000) }], rewardItems: [{ count: 1, item: it("Salewa", 20000) }] }],
});
const gets = item.barters.filter((b) => b.kind === "get");
assert.equal(gets[0].trader, "Jaeger", "best saving first");
assert.equal(gets[0].cost, 20000);
assert.equal(gets[0].value, 50000);
assert.equal(gets[0].give, "2× Wires");
assert.equal(gets[1].unlock, "Debut");
const use = item.barters.find((b) => b.kind === "use");
assert.equal(use.value, 20000);
assert.equal(use.get, "1× Salewa");
console.log("price check extras: all assertions passed");
