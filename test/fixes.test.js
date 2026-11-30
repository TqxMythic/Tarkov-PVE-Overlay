// Our own fixes on top of tarkov.dev data. Run with: npm test
const assert = require("assert");
const { applyFixes, merge } = require("../dist/main/fixes.js");
const { isNewer } = require("../dist/main/updater.js");

assert.deepEqual(merge({ a: 1, b: { c: 2, d: [1] } }, { b: { d: [9], e: 3 } }), { a: 1, b: { c: 2, d: [9], e: 3 } });
assert.equal(merge({}, JSON.parse('{"__proto__": {"x": 1}}')).x, undefined, "no prototype pollution");

const tasks = [{ id: "q1", name: "Debut", objectives: [{ id: "o1", description: "Kill 5 scavs", zones: [] }] }];
let r = applyFixes("tasks", "pve", tasks, [
  { mode: "both", dataset: "tasks", target: "q1/o1", patch: { zones: [{ map: { normalizedName: "customs" }, position: { x: 1, y: 0, z: 2 } }] } },
  { mode: "regular", dataset: "tasks", target: "q1", patch: { name: "PVP only" } },
  { mode: "pve", dataset: "tasks", target: "q2", patch: { name: "New quest", objectives: [] } },
  { mode: "pve", dataset: "tasks", target: "q1", patch: { kappaRequired: true }, enabled: false },
]);
assert.equal(r.applied, 2);
assert.equal(r.data[0].name, "Debut", "a regular-only fix doesn't touch PVE");
assert.equal(r.data[0].objectives[0].zones[0].position.x, 1);
assert.equal(r.data[0].objectives[0].description, "Kill 5 scavs");
assert.equal(r.data[1].id, "q2");
assert.equal(tasks[0].objectives[0].zones.length, 0, "input isn't changed");

r = applyFixes("items", "pve", { a: { id: "a", name: "A", avg24hPrice: 5 }, b: { id: "b" } }, [
  { mode: "pve", dataset: "items", target: "a", patch: { avg24hPrice: 10 } },
  { mode: "pve", dataset: "items", target: "b", patch: { _delete: true } },
]);
assert.deepEqual(r.data, { a: { id: "a", name: "A", avg24hPrice: 10 } });

r = applyFixes("maps", "pve", { maps: {}, extracts: { customs: [] } }, [{ mode: "both", dataset: "maps", target: "customs", patch: { extracts: [{ name: "X", faction: "pmc", x: 1, z: 1 }] } }]);
assert.equal(r.data.extracts.customs[0].name, "X");
r = applyFixes("maps", "pve", { maps: {}, extracts: { customs: [1] } }, [{ mode: "pve", dataset: "maps", target: "customs", patch: { bosses: [{ name: "Reshala", chance: 0.75, zone: "Dorms", x: 1, z: 1 }] } }]);
assert.equal(r.applied, 1);
assert.equal(r.data.bosses.customs[0].name, "Reshala");
assert.deepEqual(r.data.extracts.customs, [1]);
r = applyFixes("maps", "pve", { maps: {}, extracts: {} }, [{ mode: "both", dataset: "maps", target: "woods", patch: { mines: [{ x: 1, z: 1, outline: [[0, 0], [1, 0], [1, 1]] }] } }]);
assert.equal(r.data.mines.woods.length, 1);
r = applyFixes("maps", "pve", { maps: {}, extracts: {}, bosses: { customs: [{ name: "A" }] } }, [{ mode: "both", dataset: "maps", target: "customs", patch: { addBosses: [{ name: "B" }] } }]);
assert.deepEqual(r.data.bosses.customs.map((b) => b.name), ["A", "B"]);

r = applyFixes("hideout", "pve", [{ id: "s1", name: "Workbench" }], [{ mode: "pve", dataset: "hideout", target: "s1", patch: { _delete: true } }]);
assert.deepEqual(r.data, []);

assert.ok(isNewer("v0.1.2", "0.1.1") && isNewer("1.0.0", "0.9.9") && !isNewer("v0.1.1", "0.1.1") && !isNewer("0.1.0", "0.1.1"));

console.log("fixes: all assertions passed");
