// The cache rules on their own, with a fake clock. Run with: npm test
const assert = require("assert");
const { createCache, fromFirst } = require("../dist/main/dataCache.js");

(async () => {
  let t = 1_000_000;
  const disk = new Map();
  const store = { read: async (k) => disk.get(k) ?? null, write: async (k, e) => void disk.set(k, e) };
  const c = createCache(store, () => t);
  let n = 0;
  let fail = false;
  const fetcher = async () => {
    n++;
    if (fail) throw new Error("down");
    return `v${n}`;
  };

  // Several callers at once download once.
  const [a, b] = await Promise.all([c.cached("k", 1000, fetcher), c.cached("k", 1000, fetcher)]);
  assert.equal(a.value, "v1"); assert.equal(b.value, "v1"); assert.equal(n, 1);
  assert.equal(disk.get("k").value, "v1", "saved to disk");

  // Fresh: no download.
  t += 500;
  assert.equal((await c.cached("k", 1000, fetcher)).value, "v1"); assert.equal(n, 1);

  // Stale: old value at once, refresh in the background.
  t += 1000;
  assert.equal((await c.cached("k", 1000, fetcher)).value, "v1");
  await c.settled("k");
  assert.equal(n, 2);
  assert.equal((await c.cached("k", 1000, fetcher)).value, "v2");

  // A failed background refresh keeps the old value, says why, and waits 5 minutes to retry.
  t += 2000;
  fail = true;
  await c.cached("k", 1000, fetcher);
  await c.settled("k");
  assert.equal(n, 3);
  const r = await c.cached("k", 1000, fetcher);
  assert.equal(r.value, "v2"); assert.equal(r.error, "down");
  await c.settled("k");
  assert.equal(n, 3, "no retry straight away");
  t += 5 * 60_000;
  fail = false;
  await c.cached("k", 1000, fetcher);
  await c.settled("k");
  assert.equal(n, 4);
  assert.equal((await c.cached("k", 1000, fetcher)).error, null);

  // A new start reads the disk copy.
  const c2 = createCache(store, () => t);
  assert.equal((await c2.cached("k", 1e9, fetcher)).value, "v4");

  // fromFirst: skips sources that are empty or fail; throws the last error if none has it.
  assert.equal(await fromFirst([async () => null, async () => { throw new Error("x"); }, async () => 3]), 3);
  await assert.rejects(fromFirst([async () => null, async () => { throw new Error("last"); }]), /last/);

  console.log("data cache: all assertions passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
