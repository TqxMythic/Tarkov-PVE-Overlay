// Daily review list from the Escape from Tarkov wiki (escapefromtarkov.fandom.com), saved to the
// wiki_watch table: quest pages edited in the last 2 days, and recently changed wiki quests tarkov.dev doesn't list.
// It only stores page titles, links and edit summaries, not wiki text. Needs SUPABASE_SYNC_TOKEN.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { SUPABASE_URL, SUPABASE_KEY } = require("../dist/main/dbConfig.js");

const WIKI = "https://escapefromtarkov.fandom.com";
const UA = { "User-Agent": "tarkov-pve-overlay-wiki-watch/1.0 (github.com/TqxMythic/Tarkov-PVE-Overlay)" };
const token = process.env.SUPABASE_SYNC_TOKEN;
if (!token) throw new Error("SUPABASE_SYNC_TOKEN is not set");

const api = async (params) => {
  const u = new URL(`${WIKI}/api.php`);
  for (const [k, v] of Object.entries({ format: "json", formatversion: "2", ...params })) u.searchParams.set(k, String(v));
  const r = await fetch(u, { headers: UA });
  if (!r.ok) throw new Error(`wiki answered ${r.status}`);
  return r.json();
};
const norm = (s) => s.toLowerCase().replace(/[’']/g, "'").replace(/_/g, " ").replace(/\s+/g, " ").trim();
const pageUrl = (title) => `${WIKI}/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

// Our quests (PVE), from the overlay's own database.
const r = await fetch(`${SUPABASE_URL}/rest/v1/datasets?select=data&mode=eq.pve&name=eq.tasks`, { headers: { apikey: SUPABASE_KEY } });
if (!r.ok) throw new Error(`datasets answered ${r.status}`);
const tasks = (await r.json())[0]?.data ?? [];
const byName = new Map();
for (const t of tasks) {
  byName.set(norm(t.name), t);
  if (t.wikiLink) byName.set(norm(decodeURIComponent(t.wikiLink.split("/wiki/")[1] ?? "")), t);
}
console.log(`${tasks.length} quests in our data`);

// Every quest page on the wiki.
const wikiQuests = [];
let cont = {};
do {
  const j = await api({ action: "query", list: "categorymembers", cmtitle: "Category:Quests", cmnamespace: 0, cmlimit: 500, ...cont });
  wikiQuests.push(...(j.query?.categorymembers ?? []).map((m) => m.title));
  cont = j.continue ?? null;
} while (cont);
console.log(`${wikiQuests.length} quest pages on the wiki`);
const isQuest = new Set(wikiQuests.map(norm));

// Recent changes to quest pages. Edits from the last 2 days go on the list; a quest page changed in
// the last 14 days that our data doesn't have is listed as missing (new quests get edited a lot;
// old event or removed quests that never change stay off the list).
const rows = [];
const missing = new Map();
const editsSince = Date.now() - 2 * 86400_000;
cont = {};
do {
  const j = await api({ action: "query", list: "recentchanges", rcnamespace: 0, rcend: new Date(Date.now() - 14 * 86400_000).toISOString(), rcshow: "!bot", rctype: "edit|new", rcprop: "title|timestamp|comment|sizes", rclimit: 500, ...cont });
  for (const c of j.query?.recentchanges ?? []) {
    if (!isQuest.has(norm(c.title)) || /^(quests|quest)$/i.test(c.title)) continue;
    const t = byName.get(norm(c.title));
    if (!t) {
      if (!missing.has(c.title)) missing.set(c.title, { kind: "missing", title: c.title, url: pageUrl(c.title), summary: "Quest page changed recently, but tarkov.dev doesn't list this quest" });
      continue;
    }
    if (Date.parse(c.timestamp) < editsSince) continue;
    if (Math.abs((c.newlen ?? 0) - (c.oldlen ?? 0)) < 10 && !c.comment) continue;
    rows.push({ kind: "edited", title: c.title, url: pageUrl(c.title), summary: c.comment || "(no edit summary)", edited_at: c.timestamp, task_id: t.id });
  }
  cont = j.continue ?? null;
} while (cont);
rows.push(...missing.values());

const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/sync_wiki_put`, {
  method: "POST",
  headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ p_token: token, p_rows: rows }),
});
if (!res.ok) throw new Error(`sync_wiki_put answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
console.log(`${rows.filter((x) => x.kind === "missing").length} missing, ${rows.filter((x) => x.kind === "edited").length} edits; ${await res.text()} new rows`);
for (const x of rows.slice(0, 15)) console.log(`  ${x.kind}: ${x.title} — ${x.summary}`);
