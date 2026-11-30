// Supabase Edge Function "patch-watch": checks Battlestate's official Steam announcements for
// Escape from Tarkov (app 3932890) and the PVE Zone (app 4091290) once an hour (pg_cron).
// A new post titled like a patch, hotfix, wipe or maintenance is saved to public.game_patches
// (title, link and date only, not the post text). For a new one, patch_put asks sync-data to
// refresh both modes right away, and the overlay shows "the game was just patched" for 2 days.
// Public Steam Web API, no key. Runs at most once every 50 minutes.
declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APPS = [3932890, 4091290];
const PATCH = /\b(patch|hotfix|hot-fix|update|wipe|maintenance|technical works|restart)\b/i;
const NOT_PATCH = /\b(diary|drops?|discount|sale|award|nomination|stream|contest|giveaway)\b/i;

const db = (path: string, body: unknown) =>
  fetch(`${URL_}/rest/v1/${path}`, {
    method: "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async () => {
  try {
    const claim = await db("rpc/job_claim", { p_name: "patch-watch", p_gap: "50 minutes" });
    if (!claim.ok) throw new Error(`job_claim answered ${claim.status}`);
    if (!(await claim.json())) return json({ skipped: "ran in the last 50 minutes" });

    const rows: Record<string, unknown>[] = [];
    for (const app of APPS) {
      const r = await fetch(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${app}&count=20&maxlength=1&feeds=steam_community_announcements`, {
        headers: { "User-Agent": "tarkov-pve-overlay-patch-watch/1.0" },
      });
      if (!r.ok) throw new Error(`Steam answered ${r.status} for app ${app}`);
      const items: { gid: string; title: string; url: string; date: number; feedname?: string }[] = (await r.json()).appnews?.newsitems ?? [];
      for (const n of items) {
        if (n.feedname && n.feedname !== "steam_community_announcements") continue;
        if (!n.gid || !n.title || !PATCH.test(n.title) || NOT_PATCH.test(n.title)) continue;
        rows.push({ gid: String(n.gid), app, title: n.title.slice(0, 200), url: String(n.url ?? "").slice(0, 500), posted_at: new Date(n.date * 1000).toISOString() });
      }
    }
    const put = await db("rpc/patch_put", { p_rows: rows });
    if (!put.ok) throw new Error(`patch_put answered ${put.status}: ${(await put.text()).slice(0, 200)}`);
    return json({ seen: rows.length, new: await put.json() });
  } catch (err) {
    console.error(err);
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
