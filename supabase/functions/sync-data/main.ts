// Supabase Edge Function "sync-data": copies tarkov.dev's JSON files for one mode into the
// datasets table, with our fixes applied. pg_cron calls it hourly for pve and regular.
// It needs no secret: whoever calls it, it refreshes a mode at most once every 45 minutes.
//
// Our copy outlives tarkov.dev: a download that fails keeps the rows we have, a dataset that shrinks
// by more than 15% (a broken or half-empty file) isn't saved, and a dataset put on hold
// (private.restore_dataset) isn't touched. Daily backups: private.dataset_backups.
//
// Accuracy checks (0.3.2, src/main/dataChecks.ts): flea prices that jump 5x in an hour are held until
// the next sync confirms them, and changes to quests, hideout levels and key locks since the last
// sync go to private.data_checks for review (marked "after patch" when BSG posted a patch in the
// last 3 days). A patch found by patch-watch lets the next call skip the 45-minute wait once.
// Deployed as a bundle (scripts/build-edge.mjs) because it shares the builders with the app.
import { buildBarters, buildGame, buildHideout, buildItems, buildMaps, buildPrices, buildTasks, buildTraders } from "../../../src/main/jsonData.ts";
import { datasetSize, shrankTooMuch } from "../../../src/main/syncGuard.ts";
import { applyFixes, type Fix } from "../../../src/main/fixes.ts";
import { diffDigest, guardPrices, hideoutDigest, lockDigest, taskDigest, type Change, type Digest, type Suspect } from "../../../src/main/dataChecks.ts";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MIN_GAP_MS = 45 * 60_000;
const db = (path: string, init: RequestInit = {}) =>
  fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
const get = async (mode: string, f: string) => {
  const r = await fetch(`https://json.tarkov.dev/${mode}/${f}`);
  if (!r.ok) throw new Error(`${mode}/${f} answered ${r.status}`);
  return (await r.json()).data;
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const mode = new URL(req.url).searchParams.get("mode");
  if (mode !== "pve" && mode !== "regular") return json({ error: "mode must be pve or regular" }, 400);
  const last = await db(`datasets?select=updated_at&mode=eq.${mode}&name=eq.items`).then((r) => r.json()).catch(() => []);
  const at = Date.parse(last?.[0]?.updated_at ?? "");
  // Newest patch BSG posted on Steam (patch-watch fills game_patches).
  const patchRow: { title: string; url: string; posted_at: string; found_at: string } | undefined = await db("game_patches?select=title,url,posted_at,found_at&order=posted_at.desc&limit=1")
    .then((r) => (r.ok ? r.json() : []))
    .then((r) => r[0])
    .catch(() => undefined);
  const patchFound = Date.parse(patchRow?.found_at ?? "");
  const patchAt = Date.parse(patchRow?.posted_at ?? "");
  const newPatch = Number.isFinite(patchFound) && (!Number.isFinite(at) || patchFound > at) && Date.now() - patchFound < 6 * 3600_000 && Date.now() - patchAt < 3 * 86400_000;
  if (Number.isFinite(at) && Date.now() - at < MIN_GAP_MS && !newPatch) return json({ mode, skipped: "updated recently", updated_at: last[0].updated_at });
  const patch = patchRow && Number.isFinite(patchAt) ? { title: patchRow.title, url: patchRow.url, at: patchAt } : null;
  const afterPatch = !!patch && Date.now() - patch.at < 3 * 86400_000;

  try {
    const fixes: Fix[] = await db("fixes?select=*&enabled=eq.true&order=id").then((r) => (r.ok ? r.json() : []));
    // Fingerprints and price suspects from the last sync, and the prices we saved last time.
    const state: { digests?: Record<string, Digest>; suspects?: Record<string, Suspect> } = await db("rpc/sync_state_get", { method: "POST", body: JSON.stringify({ p_mode: mode }) })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
    const oldPrices = await db(`datasets?select=data&mode=eq.${mode}&name=eq.prices`).then((r) => (r.ok ? r.json() : [])).then((r) => r[0]?.data).catch(() => null);
    const out: [string, unknown, number][] = [];
    const fix = <T>(name: string, data: T) => {
      const r = applyFixes(name, mode, data, fixes);
      out.push([name, r.data, r.applied]);
      return r.data;
    };
    // One file at a time, so the big ones (items ~17 MB, maps ~9 MB) aren't in memory together.
    const tradersRaw = await get(mode, "traders");
    const tradersEn = await get(mode, "traders_en");
    const T = fix("traders", buildTraders(tradersRaw, tradersEn));
    const mapsEn = await get(mode, "maps_en");
    let mapsFile = await get(mode, "maps");
    const M = fix("maps", buildMaps(mapsFile.maps, mapsEn, mapsFile.lootContainers));
    const goons = buildGame(undefined, undefined, undefined, mapsFile, mapsEn).goons;
    mapsFile = null;
    let itemsFile = await get(mode, "items");
    const guarded = guardPrices(buildItems(itemsFile.items, await get(mode, "items_en"), T), oldPrices, state?.suspects);
    const I = fix("items", guarded.items);
    // Trader restocks, flea fee rates, scav cooldown and Goons reports: small and refreshed often by the app.
    out.push(["game", { ...buildGame(tradersRaw, tradersEn, { fleaMarket: itemsFile.fleaMarket, settings: itemsFile.settings }, undefined), goons, patch }, 0]);
    itemsFile = null;
    // Prices alone (a few hundred KB) so the app can refresh them hourly without the 5 MB item file.
    out.push(["prices", buildPrices(I), 0]);
    const tasks = fix("tasks", buildTasks((await get(mode, "tasks")).tasks, await get(mode, "tasks_en"), I, T, M.maps));
    const H = fix("hideout", buildHideout(await get(mode, "hideout"), await get(mode, "hideout_en"), I, T));
    const crafts = await get(mode, "crafts");
    fix("crafts", Array.isArray(crafts) ? crafts : Object.values(crafts));
    fix("barters", buildBarters(await get(mode, "barters"), T));
    if (Object.keys(I).length < 1000 || tasks.length < 100) throw new Error("tarkov.dev data looks incomplete, not saving");

    // What we already have: sizes (to refuse a dataset that shrank a lot) and holds.
    const statsRes = await db("rpc/dataset_stats", { method: "POST", body: JSON.stringify({ p_mode: mode }) });
    const stats: { name: string; n: number; hold_until: string | null }[] = statsRes.ok ? await statsRes.json() : [];
    const kept: string[] = [];
    const now = new Date().toISOString();
    for (const [name, data, applied] of out) {
      const old = stats.find((r) => r.name === name);
      if (old?.hold_until && Date.parse(old.hold_until) > Date.now()) {
        kept.push(`${name} (on hold)`);
        continue;
      }
      if (old && shrankTooMuch(old.n, datasetSize(data))) {
        kept.push(`${name} (new copy has ${datasetSize(data)} entries, we have ${old.n})`);
        continue;
      }
      const r = await db("datasets?on_conflict=mode,name", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ mode, name, data, fixes_applied: applied, updated_at: now }),
      });
      // One dataset failing (e.g. "game" before the 0.3.0 SQL ran) mustn't stop the others.
      if (!r.ok) kept.push(`${name} (not saved: ${r.status} ${(await r.text()).slice(0, 120)})`);
    }
    if (kept.length) console.warn(`kept our copy of: ${kept.join("; ")}`);

    // Accuracy checks: what changed since the last sync, and prices held back.
    const digests = { tasks: taskDigest(tasks), hideout: hideoutDigest(H), locks: lockDigest(M.locks, I) };
    const changes: Change[] = [
      ...diffDigest("tasks", state?.digests?.tasks, digests.tasks),
      ...diffDigest("hideout", state?.digests?.hideout, digests.hideout),
      ...diffDigest("locks", state?.digests?.locks, digests.locks),
      ...guarded.held.slice(0, 30).map((h) => ({ dataset: "prices", target: h.id, name: h.name, change: `price held at ${h.was} ₽, tarkov.dev says ${h.now} ₽ (used if the next sync agrees)` })),
    ];
    if (changes.length) {
      const r = await db("rpc/data_checks_put", { method: "POST", body: JSON.stringify({ p_mode: mode, p_after_patch: afterPatch, p_rows: changes }) });
      if (!r.ok) console.warn(`data_checks_put answered ${r.status}`);
    }
    const sr = await db("rpc/sync_state_put", { method: "POST", body: JSON.stringify({ p_mode: mode, p_state: { digests, suspects: guarded.suspects } }) });
    if (!sr.ok) console.warn(`sync_state_put answered ${sr.status}`);
    return json({ mode, saved: out.filter(([n]) => !kept.some((k) => k.startsWith(`${n} `))).map(([n, , a]) => `${n} (${a} fixes)`), kept, changes: changes.length, pricesHeld: guarded.held.length, newPatch, at: now });
  } catch (err) {
    console.error(err);
    return json({ mode, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
