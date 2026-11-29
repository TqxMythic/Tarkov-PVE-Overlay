// Quest tracker: turning tarkov.dev quests into steps, and tracking / ticking in progress.json.
// Run with: npm test
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { toQuest } = require("../dist/main/quests.js");
const { Progress } = require("../dist/main/progress.js");

const task = {
  id: "t1",
  name: "Debut",
  minPlayerLevel: 1,
  wikiLink: "https://escapefromtarkov.fandom.com/wiki/Debut",
  kappaRequired: true,
  trader: { name: "Prapor" },
  map: null,
  objectives: [
    { id: "o1", type: "shoot", description: "Eliminate 5 Scavs on Customs", optional: false, maps: [{ name: "Customs", normalizedName: "customs" }], count: 5, requiredKeys: [] },
    { id: "o2", type: "giveItem", description: "Hand over 2 MP-133", optional: false, maps: [], count: 2, foundInRaid: true, items: [{ id: "i", name: "MP-133", shortName: "MP-133" }] },
    { id: "o3", type: "visit", description: "Locate the room", optional: true, maps: [{ name: "Night Factory", normalizedName: "night-factory" }],
      requiredKeys: [[{ shortName: "Key A" }, { shortName: "Key B" }], [null], []] },
  ],
};

const q = toQuest(task, "started", true, new Set(["o2"]));
assert.equal(q.trader, "Prapor");
assert.equal(q.kappa, true);
assert.deepEqual(q.mapKeys, ["customs", "factory"], "night factory counts as factory");
assert.deepEqual(q.steps.map((s) => s.done), [false, true, false]);
assert.equal(q.steps[1].fir, true);
assert.equal(q.steps[2].optional, true);
assert.deepEqual(q.steps[2].keys, [["Key A", "Key B"]], "empty key groups are dropped");
assert.deepEqual(q.steps[1].mapKeys, [], "hand-ins happen on any map");
assert.equal(toQuest({ ...task, wikiLink: "javascript:alert(1)" }, null, false, new Set()).wiki, null, "only https wiki links");
console.log("quest steps: all assertions passed");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ovl-quests-"));
const file = path.join(dir, "progress.json");
// An older progress.json without tracked/done still loads.
fs.writeFileSync(file, JSON.stringify({ version: 1, backfilled: [], modes: { pve: { quests: {}, sales: [], expired: [] } } }));
const p = new Progress(file);
assert.deepEqual(p.mode("pve").tracked, []);
assert.equal(p.setTracked("pve", "t1", true), true);
assert.equal(p.setTracked("pve", "t1", true), false, "already tracked");
assert.equal(p.setStepDone("pve", "o1", true), true);
assert.deepEqual(p.mode("regular").tracked, [], "PVP tracked separately");

const ev = (taskId, status, at) => ({ kind: "quest", eventId: `${taskId}${status}${at}`, at, mode: "pve", taskId, status });
// Finishing a tracked quest untracks it.
assert.equal(p.apply([ev("t1", "finished", 2000)]), true);
assert.deepEqual(p.mode("pve").tracked, []);
// Auto-track only for quests started after the cut-off (not old log backfill).
p.apply([ev("t2", "started", 500), ev("t3", "started", 5000)], { autoTrack: true, autoTrackAfter: 1000 });
assert.deepEqual(p.mode("pve").tracked, ["t3"]);
p.apply([ev("t4", "started", 6000)]);
assert.deepEqual(p.mode("pve").tracked, ["t3"], "no auto-track when off");
// Favorites are separate from tracking, and drop off when the quest is finished.
assert.deepEqual(p.mode("pve").favorites, [], "older file gets an empty favorites list");
assert.equal(p.setFavorite("pve", "t5", true), true);
assert.equal(p.setFavorite("pve", "t5", true), false);
assert.deepEqual(p.mode("pve").tracked, ["t3"], "favoriting doesn't track");
p.apply([ev("t5", "failed", 7000)]);
assert.deepEqual(p.mode("pve").favorites, ["t5"], "a failed quest stays favorited");
p.apply([ev("t5", "finished", 8000)]);
assert.deepEqual(p.mode("pve").favorites, []);
p.setFavorite("pve", "t6", true);
p.flush();
const saved = JSON.parse(fs.readFileSync(file, "utf8"));
assert.deepEqual(saved.modes.pve.tracked, ["t3"]);
assert.deepEqual(saved.modes.pve.done, ["o1"]);
assert.deepEqual(saved.modes.pve.favorites, ["t6"]);
fs.rmSync(dir, { recursive: true, force: true });
console.log("quest tracking: all assertions passed");
{
  const t = { id: "s", name: "Spots", trader: null, map: null, objectives: [
    { id: "a", type: "visit", description: "Go there", optional: false, maps: [], zones: [
      { map: { normalizedName: "customs" }, position: { x: 10, y: 0, z: 20 } },
      { map: { normalizedName: "customs" }, position: { x: 11, y: 0, z: 21 } },
      { map: { normalizedName: "night-factory" }, position: { x: 1, y: 0, z: 2 } }, null] },
    { id: "b", type: "findQuestItem", description: "Find it", optional: false, maps: [],
      possibleLocations: [{ map: { normalizedName: "woods" }, positions: [{ x: 5, y: 1, z: 6 }, null] }] },
  ] };
  const q = toQuest(t, null, true, new Set());
  assert.deepEqual(q.steps[0].spots, [{ mapKey: "customs", x: 10, z: 20 }, { mapKey: "factory", x: 1, z: 2 }], "near-duplicates merged, night factory → factory");
  assert.deepEqual(q.steps[1].spots, [{ mapKey: "woods", x: 5, z: 6 }]);
  console.log("quest map spots: all assertions passed");
}
