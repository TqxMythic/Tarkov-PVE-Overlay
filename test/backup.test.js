// Progress backup: merging a backup from another PC, and the background sync. Run with: npm test
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Progress } = require("../dist/main/progress.js");
const { ProgressBackup, backupId } = require("../dist/main/progressBackup.js");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ovl-backup-"));
const fresh = (name) => new Progress(path.join(dir, `${name}.json`));

// Old PC: tracked quests, ticked steps, hideout, a finished quest and a sale.
const oldPc = fresh("old");
oldPc.apply([
  { kind: "quest", eventId: "e1", at: 1000, mode: "pve", taskId: "t1", status: "started" },
  { kind: "quest", eventId: "e2", at: 2000, mode: "pve", taskId: "t2", status: "finished" },
  { kind: "flea-sold", eventId: "s1", at: 3000, mode: "pve", itemId: "gpu", count: 1, roubles: 400000 },
]);
oldPc.setTracked("pve", "t1", true);
oldPc.setStepDone("pve", "o1", true);
oldPc.setHideoutLevel("pve", "med", 2);
const backup = JSON.parse(JSON.stringify(oldPc.snapshot()));
assert.ok(backup.changedAt > 0);

// New PC that read some old logs at first start (log events don't count as "your" changes).
const newPc = fresh("new");
newPc.apply([{ kind: "quest", eventId: "e3", at: 2500, mode: "pve", taskId: "t3", status: "started" }]);
assert.equal(newPc.snapshot().changedAt, 0, "reading logs isn't a change of yours");
assert.equal(newPc.mergeBackup(backup), true);
const m = newPc.mode("pve");
assert.deepEqual(m.tracked, ["t1"]);
assert.deepEqual(m.done, ["o1"]);
assert.deepEqual(m.hideout, { med: 2 });
assert.deepEqual(Object.keys(m.quests).sort(), ["t1", "t2", "t3"], "quests from both PCs");
assert.equal(m.sales.length, 1);
assert.equal(newPc.mergeBackup(backup), false, "merging twice changes nothing");

// Your newer picks win over an older backup; logged events are still merged.
newPc.setStepDone("pve", "o1", false);
newPc.setStepDone("pve", "o9", true);
const older = { ...backup, modes: { ...backup.modes, pve: { ...backup.modes.pve, sales: [...backup.modes.pve.sales, { eventId: "s2", at: 4000, itemId: "x", count: 1, roubles: 5 }] } } };
assert.equal(newPc.mergeBackup(older), true);
assert.deepEqual(newPc.mode("pve").done, ["o9"], "an untick here isn't undone by the older backup");
assert.equal(newPc.mode("pve").sales.length, 2);

// Junk never breaks anything.
for (const junk of [null, 42, "x", { modes: 3 }, { changedAt: Date.now() * 2, modes: { pve: { quests: { a: { status: "hacked", at: 1 } }, tracked: [1, 2] } } }]) newPc.mergeBackup(junk);
assert.equal(newPc.mode("pve").quests.a, undefined);

assert.match(backupId("ABCD-EFGH-JKMN"), /^[0-9a-f]{64}$/);
assert.notEqual(backupId("ABCD-EFGH-JKMN"), backupId("ABCD-EFGH-JKMP"));

(async () => {
  // Background sync: read, merge, save the merged copy. The code itself never leaves the PC.
  let stored = backup;
  const calls = [];
  let merged = 0;
  const pc = fresh("third");
  const b = new ProgressBackup({
    code: () => "ABCD-EFGH-JKMN",
    enabled: () => true,
    progress: () => pc,
    machine: () => "machine-123",
    url: "https://db.example",
    key: "anon",
    onMerged: () => merged++,
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, body });
      if (body.p_data) stored = body.p_data;
      return { ok: true, status: 200, json: async () => ({ data: stored }) };
    },
  });
  const r = await b.sync();
  assert.equal(r.ok, true, r.message);
  assert.equal(merged, 1);
  assert.deepEqual(pc.mode("pve").tracked, ["t1"]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://db.example/rest/v1/rpc/progress_sync");
  assert.equal(calls[0].body.p_data, null, "first it reads");
  assert.ok(calls[1].body.p_data.modes.pve, "then it saves");
  assert.ok(!JSON.stringify(calls).includes("ABCD-EFGH-JKMN"), "only the code's hash is sent");
  b.stop();

  // Off: nothing is sent.
  const off = new ProgressBackup({ code: () => "ABCD-EFGH-JKMN", enabled: () => false, progress: () => pc, machine: () => "m", url: "x", key: "k", onMerged() {}, fetch: async () => assert.fail("sent while off") });
  assert.equal((await off.sync()).ok, false);

  // Server says no: a friendly message, no crash.
  const bad = new ProgressBackup({ code: () => "ABCD-EFGH-JKMN", enabled: () => true, progress: () => pc, machine: () => "m", url: "x", key: "k", onMerged() {}, fetch: async () => ({ ok: true, status: 200, json: async () => ({ error: "unknown" }) }) });
  assert.match((await bad.sync()).message, /activated/);
  console.log("progress backup: all assertions passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
