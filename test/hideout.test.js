// Hideout: what to build next, and crafts limited to your station levels. Run with: npm test
const assert = require("assert");
const { hideoutPlan, bestCrafts } = require("../dist/main/between.js");

const lvl = (level, items, needs = [], extra = {}) => ({
  level, constructionTime: 3600 * 2,
  itemRequirements: items.map(([name, count]) => ({ count, item: { id: name, name, shortName: name } })),
  stationLevelRequirements: needs.map(([id, name, level]) => ({ level, station: { id, name } })),
  traderRequirements: extra.traders ?? [], skillRequirements: extra.skills ?? [],
});
const stations = [
  { id: "gen", name: "Generator", normalizedName: "generator", levels: [lvl(1, [["Wires", 5]]), lvl(2, [["Wires", 3], ["Bolts", 2]])] },
  { id: "med", name: "Medstation", normalizedName: "medstation", levels: [lvl(1, [["Bandage", 2]], [["gen", "Generator", 2]])] },
  { id: "lav", name: "Lavatory", normalizedName: "lavatory", levels: [lvl(1, [["Wires", 1]], [], { traders: [{ value: 2, requirementType: "loyaltyLevel", trader: { name: "Jaeger" } }] })] },
  { id: "stash", name: "Stash", normalizedName: "stash", levels: [lvl(1, [])] },
];
const plan = hideoutPlan(stations, { gen: 1, stash: 1 });
assert.deepEqual(plan.next.map((n) => `${n.station} ${n.level}`), ["Lavatory 1", "Generator 2"], "fewest items first");
assert.deepEqual(plan.blocked, [{ station: "Medstation", level: 1, needs: ["Generator 2"] }]);
assert.equal(plan.maxed, 1, "stash is maxed");
assert.deepEqual(plan.items, [{ name: "Wires", count: 4 }, { name: "Bolts", count: 2 }], "items added up");
assert.deepEqual(plan.next[0].traders, ["Jaeger LL2"]);
assert.equal(plan.next[1].hours, 2);

const item = (name, sell, buy) => ({ id: name, name, avg24hPrice: null, lastLowPrice: null, sellFor: [{ priceRUB: sell }], buyFor: [{ priceRUB: buy }] });
const crafts = [
  { id: "a", duration: 3600, level: 2, station: { id: "med", name: "Medstation" }, rewardItems: [{ count: 1, item: item("Salewa", 50000, 0) }], requiredItems: [] },
  { id: "b", duration: 3600, level: 1, station: { id: "lav", name: "Lavatory" }, rewardItems: [{ count: 1, item: item("Bleach", 10000, 0) }], requiredItems: [] },
];
assert.equal(bestCrafts(crafts).length, 2, "no levels set: every craft");
assert.deepEqual(bestCrafts(crafts, 5, { med: 1, lav: 1 }).map((c) => c.name), ["Bleach"], "medstation 2 craft needs level 2");
assert.deepEqual(bestCrafts(crafts, 5, { lav: 1 }).map((c) => c.name), ["Bleach"], "unset station counts as not built");
console.log("hideout: all assertions passed");
{
  const cash = [{ id: "stash", name: "Stash", normalizedName: "stash", levels: [{ level: 1, constructionTime: 0, itemRequirements: [
    { count: 2500000, item: { id: "5449016a4bdc2d6f028b456f", name: "Roubles", shortName: "RUB" } }, { count: 2, item: { id: "x", name: "Bolts", shortName: "Bolts" } }],
    stationLevelRequirements: [], traderRequirements: [], skillRequirements: [] }] }];
  const p = hideoutPlan(cash, {});
  assert.deepEqual(p.next[0].money, ["₽ 2,500,000"]);
  assert.deepEqual(p.items, [{ name: "Bolts", count: 2 }], "money isn't an item to keep");
  console.log("hideout money: all assertions passed");
}
