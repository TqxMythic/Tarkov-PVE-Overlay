// Supabase Edge Function "wiki-watch": daily review list from the Escape from Tarkov wiki
// (escapefromtarkov.fandom.com), saved to the wiki_watch table. pg_cron calls it at 11:41 UTC.
// Lists quest pages edited in the last 2 days, and recently changed wiki quests tarkov.dev doesn't list.
// Stores only page titles, links and edit summaries, not wiki text. Runs at most once every 20 hours.
declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WIKI = "https://escapefromtarkov.fandom.com";
const UA = { "User-Agent": "tarkov-pve-overlay-wiki-watch/1.0 (github.com/TqxMythic/Tarkov-PVE-Overlay)" };

const db = (path: string, body?: unknown) =>
  fetch(`${URL_}/rest/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const api = async (params: Record<string, unknown>) => {
  const u = new URL(`${WIKI}/api.php`);
  for (const [k, v] of Object.entries({ format: "json", formatversion: "2", ...params })) u.searchParams.set(k, String(v));
  const r = await fetch(u, { headers: UA });
  if (!r.ok) throw new Error(`wiki answered ${r.status}`);
  return r.json();
};
const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/_/g, " ").replace(/\s+/g, " ").trim();
const pageUrl = (title: string) => `${WIKI}/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async () => {
  try {
    const claim = await db("rpc/job_claim", { p_name: "wiki-watch", p_gap: "20 hours" });
    if (!claim.ok) throw new Error(`job_claim answered ${claim.status}`);
    if (!(await claim.json())) return json({ skipped: "ran in the last 20 hours" });

    const r = await db("datasets?select=data&mode=eq.pve&name=eq.tasks");
    if (!r.ok) throw new Error(`datasets answered ${r.status}`);
    const tasks: { id: string; name: string; wikiLink?: string | null }[] = (await r.json())[0]?.data ?? [];
    const byName = new Map<string, { id: string }>();
    for (const t of tasks) {
      byName.set(norm(t.name), t);
      if (t.wikiLink) byName.set(norm(decodeURIComponent(t.wikiLink.split("/wiki/")[1] ?? "")), t);
    }

    const wikiQuests: string[] = [];
    let cont: Record<string, unknown> | null = {};
    do {
      const j = await api({ action: "query", list: "categorymembers", cmtitle: "Category:Quests", cmnamespace: 0, cmlimit: 500, ...cont });
      wikiQuests.push(...(j.query?.categorymembers ?? []).map((m: { title: string }) => m.title));
      cont = j.continue ?? null;
    } while (cont);
    const isQuest = new Set(wikiQuests.map(norm));

    const rows: Record<string, unknown>[] = [];
    const missing = new Map<string, Record<string, unknown>>();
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

    if (wikiQuests.length < 100 || tasks.length < 100) throw new Error("wiki or quest data looks incomplete, not saving");
    const put = await db("rpc/wiki_watch_put", { p_rows: rows });
    if (!put.ok) throw new Error(`wiki_watch_put answered ${put.status}: ${(await put.text()).slice(0, 200)}`);
    return json({ quests: wikiQuests.length, missing: missing.size, edited: rows.length - missing.size, added: await put.json() });
  } catch (err) {
    console.error(err);
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
