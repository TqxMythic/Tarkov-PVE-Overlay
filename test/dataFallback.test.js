// Where the overlay's data comes from, and what happens when a source is down:
// our Supabase copy → tarkov.dev → the copy saved on disk. Electron is replaced with a stub
// (temporary folder, fake network) so this runs in plain Node. Run with: npm test
const assert = require("assert");
const Module = require("module");
const { mkdtempSync, writeFileSync, mkdirSync, existsSync } = require("fs");
const { join } = require("path");
const { tmpdir } = require("os");

let userData = "";
let handler = async () => new Response("", { status: 500 });
const calls = [];
const electronStub = {
  app: { getPath: () => userData },
  net: {
    fetch: async (url, init = {}) => {
      calls.push({ url, signal: init.signal });
      return handler(url, init);
    },
  },
};
const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === "electron" ? electronStub : realLoad.call(this, request, ...rest);
};

const dist = (f) => join(__dirname, "..", "dist", "main", f);
/** A fresh copy of the data module (empty memory cache) with its own empty user folder. */
function fresh() {
  for (const f of ["tarkovData.js", "dataCache.js"]) delete require.cache[require.resolve(dist(f))];
  userData = mkdtempSync(join(tmpdir(), "tpo-test-"));
  calls.length = 0;
  return require(dist("tarkovData.js"));
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const isDb = (u) => u.includes("supabase.co");
const dbRow = (data, age = 0) => json([{ data, updated_at: new Date(Date.now() - age).toISOString() }]);
const traders = { p1: { name: "Prapor", normalizedName: "prapor" } };
const rawTraders = { data: { p1: { id: "p1", name: "p1 Nickname", normalizedName: "prapor" } } };
const rawTradersEn = { data: { "p1 Nickname": "Prapor (tarkov.dev)" } };
const tarkovDev = (u) => (u.endsWith("/traders") ? json(rawTraders) : u.endsWith("/traders_en") ? json(rawTradersEn) : json({}, 404));

(async () => {
  // 1. Supabase answers: its data is used and tarkov.dev isn't asked.
  {
    const D = fresh();
    handler = async (u) => (isDb(u) ? dbRow(traders) : tarkovDev(u));
    const r = await D.getTraders("pve");
    assert.equal(r.error, null);
    assert.equal(r.value.p1.name, "Prapor");
    assert.ok(calls.every((c) => isDb(c.url)), "only the database is asked");
    assert.ok(calls.every((c) => c.signal instanceof AbortSignal), "every download has a timeout");
  }

  // 2. Supabase down (or its copy too old): built from tarkov.dev instead.
  for (const db of [async () => json({ message: "down" }, 503), async () => dbRow(traders, 7 * 3600_000), async () => { throw new Error("offline"); }]) {
    const D = fresh();
    handler = async (u) => (isDb(u) ? db() : tarkovDev(u));
    const r = await D.getTraders("pve");
    assert.equal(r.error, null);
    assert.equal(r.value.p1.name, "Prapor (tarkov.dev)");
    assert.ok(calls.some((c) => c.url.includes("json.tarkov.dev")));
    assert.ok(calls.every((c) => c.signal instanceof AbortSignal));
  }

  // 3. Everything down, but a copy on disk: the copy is used, even when it's old.
  {
    const D = fresh();
    mkdirSync(join(userData, "data-cache"), { recursive: true });
    writeFileSync(join(userData, "data-cache", "j-traders-pve.json"), JSON.stringify({ at: Date.now() - 3 * 24 * 3600_000, value: { p1: { name: "Prapor (disk)", normalizedName: "prapor" } } }));
    handler = async () => { throw new Error("offline"); };
    const r = await D.getTraders("pve");
    assert.equal(r.value.p1.name, "Prapor (disk)");
  }

  // 4. Everything down and nothing on disk: an error, no crash.
  {
    const D = fresh();
    handler = async () => { throw new Error("offline"); };
    const r = await D.getTraders("pve");
    assert.equal(r.value, null);
    assert.match(r.error, /offline/);
  }

  // 5. Old copy on disk and the network is slow: the old copy comes back at once, the new data
  //    lands in the background and is saved.
  {
    const D = fresh();
    mkdirSync(join(userData, "data-cache"), { recursive: true });
    writeFileSync(join(userData, "data-cache", "j-traders-pve.json"), JSON.stringify({ at: Date.now() - 3 * 24 * 3600_000, value: { p1: { name: "Old", normalizedName: "prapor" } } }));
    let release;
    const gate = new Promise((r) => (release = r));
    handler = async (u) => {
      await gate;
      return isDb(u) ? dbRow(traders) : tarkovDev(u);
    };
    const t0 = Date.now();
    const r = await D.getTraders("pve");
    assert.ok(Date.now() - t0 < 500, "didn't wait for the download");
    assert.equal(r.value.p1.name, "Old");
    release();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal((await D.getTraders("pve")).value.p1.name, "Prapor");
  }

  // 6. Items: the big item index plus the small hourly price table, merged.
  {
    const D = fresh();
    const item = { id: "gpu", name: "Graphics card", shortName: "GPU", normalizedName: "gpu", width: 2, height: 1, iconLink: null, avg24hPrice: 1, lastLowPrice: 1, updated: "old", types: [], sellFor: [], buyFor: [], properties: null };
    const prices = { vendors: [{ name: "Flea Market", normalizedName: "flea-market" }], items: { gpu: [400000, 390000, "new", [400000, 0], [390000, 0]] } };
    handler = async (u) => (u.includes("name=eq.items") ? dbRow({ gpu: item }) : u.includes("name=eq.prices") ? dbRow(prices) : json({}, 404));
    const r = await D.getItems("pve");
    assert.equal(r.error, null);
    assert.equal(r.value.gpu.name, "Graphics card");
    assert.equal(r.value.gpu.avg24hPrice, 400000);
    assert.deepEqual(r.value.gpu.sellFor, [{ priceRUB: 400000, vendor: { name: "Flea Market", normalizedName: "flea-market" } }]);
    assert.strictEqual((await D.getItems("pve")).value, r.value, "merged once, then reused");
    assert.ok(existsSync(join(userData, "data-cache", "j-prices-pve.json")));
  }

  // 7. No price table in the database yet (older sync): prices come from the full item download.
  {
    const D = fresh();
    const item = { id: "gpu", name: "Graphics card", shortName: "GPU", normalizedName: "gpu", width: 2, height: 1, iconLink: null, avg24hPrice: 5, lastLowPrice: 4, updated: null, types: [], sellFor: [], buyFor: [], properties: null };
    handler = async (u) => (u.includes("name=eq.items") ? dbRow({ gpu: item }) : u.includes("name=eq.prices") ? json([]) : json({}, 404));
    const r = await D.getItems("pve");
    assert.equal(r.value.gpu.avg24hPrice, 5);
  }

  // 8. tarkov.dev down and our database copy is old: the old database copy beats nothing.
  {
    const D = fresh();
    handler = async (u) => (isDb(u) ? dbRow({ p1: { name: "Prapor (old db)", normalizedName: "prapor" } }, 3 * 24 * 3600_000) : json({}, 503));
    const r = await D.getTraders("pve");
    assert.equal(r.value.p1.name, "Prapor (old db)");
  }

  console.log("data sources and offline fallback: all assertions passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
