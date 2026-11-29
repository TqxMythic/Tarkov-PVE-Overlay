// Checks craft profit maths. Run with: npm test
const assert = require("assert");
const { bestCrafts } = require("../dist/main/between.js");
const item = (name, sell, buy) => ({ id: name, name, avg24hPrice: null, lastLowPrice: null, sellFor: [{ priceRUB: sell }], buyFor: [{ priceRUB: buy }] });
const crafts = [
  { id: "a", duration: 7200, level: 1, station: { name: "Booze generator" },
    rewardItems: [{ count: 1, item: item("Moonshine", 100000, 0) }],
    requiredItems: [{ count: 2, attributes: [], item: item("Sugar", 0, 20000) }, { count: 1, attributes: [{ type: "tool" }], item: item("Tool", 0, 999999) }] },
  { id: "b", duration: 3600, level: 2, station: { name: "Lavatory" },
    rewardItems: [{ count: 2, item: item("Thing", 1000, 0) }],
    requiredItems: [{ count: 1, attributes: null, item: item("Input", 0, 5000) }] },
];
const top = bestCrafts(crafts);
assert.equal(top.length, 1, "loss-making craft is dropped");
assert.equal(top[0].name, "Moonshine");
assert.equal(top[0].profit, 60000, "tool cost is not counted");
assert.equal(top[0].perHour, 30000);
assert.equal(top[0].station, "Booze generator 1");
console.log("crafts: all assertions passed");
