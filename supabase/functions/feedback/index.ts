// Supabase Edge Function "feedback": the overlay's Send feedback form posts here, and this posts it to the
// owner's private Discord forum channel as its own forum post. The Discord webhook lives only in the database
// (private.secrets, read through the service-role-only rpc feedback_config), never in the app or the repo.
// Only PCs that activated an access key can send (rpc feedback_claim), at most 5 an hour and 15 a day each.
// "Wrong data" reports are also saved as fix suggestions (private.fix_suggestions); the Discord post
// gives the suggestion's number to accept it with private.accept_suggestion.
declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const KINDS = { bug: "Bug", idea: "Idea", data: "Wrong data" } as const;
const COLORS = { bug: 0xd0503c, idea: 0x7fb069, data: 0xe0a43a } as const;
const MAX_LOG = 300_000;
const MAX_SHOT = 7_000_000;

const rpc = (fn: string, body: unknown) =>
  fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : "");

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== "object") return json({ error: "bad request" }, 400);
    const kind = (Object.keys(KINDS) as (keyof typeof KINDS)[]).find((k) => k === b.type);
    const message = clean(b.message, 1500);
    const name = clean(b.name, 40);
    const version = clean(b.version, 20) || "?";
    const machine = clean(b.machine, 80);
    const about = clean(b.about, 120);
    if (!kind) return json({ error: "Pick Bug, Idea or Wrong data." }, 400);
    if (message.length < 5) return json({ error: "Write a little more about it." }, 400);
    const logs = typeof b.logs === "string" ? b.logs.slice(-MAX_LOG) : "";
    const shot = b.screenshot && typeof b.screenshot.data === "string" && b.screenshot.data.length < MAX_SHOT * 1.4 ? b.screenshot : null;
    const shotType = shot && /^image\/(png|jpeg)$/.test(shot.type) ? shot.type : null;

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? null;
    const claim = await rpc("feedback_claim", { p_machine: machine, p_ip: ip, p_kind: kind });
    if (!claim.ok) throw new Error(`feedback_claim answered ${claim.status}`);
    const verdict = await claim.json();
    if (verdict === "unknown") return json({ error: "This PC isn't activated. Restart the overlay and try again." }, 403);
    if (verdict === "limit") return json({ error: "That's a lot of feedback for now. Try again in an hour." }, 429);

    const cfgRes = await rpc("feedback_config", {});
    const cfg = cfgRes.ok ? await cfgRes.json() : null;
    if (!cfg?.webhook) throw new Error("no webhook configured");
    const tag = cfg.tags?.[kind];
    const ping = typeof cfg.ping === "string" && /^\d{15,22}$/.test(cfg.ping) ? cfg.ping : null;

    let suggestion: number | null = null;
    if (kind === "data") {
      const r = await rpc("feedback_suggest", { p_machine: machine, p_name: name, p_about: about, p_message: message, p_version: version });
      if (r.ok) suggestion = Number(await r.json()) || null;
      else console.error("feedback_suggest answered", r.status, await r.text());
    }

    const firstLine = (about ? `${about}: ` : "") + message.split("\n")[0].slice(0, 80);
    const payload: Record<string, unknown> = {
      username: "Overlay feedback",
      thread_name: `[${KINDS[kind]}] ${firstLine}`.slice(0, 100),
      // Ping only the owner (id from private.secrets); player text can never ping anyone.
      allowed_mentions: { parse: [], users: ping ? [ping] : [] },
      ...(ping ? { content: `<@${ping}> new ${KINDS[kind].toLowerCase()} feedback` } : {}),
      embeds: [{
        title: KINDS[kind],
        description: message,
        color: COLORS[kind],
        fields: [
          { name: "From", value: name || "(no name given)", inline: true },
          { name: "Version", value: version, inline: true },
          { name: "PC", value: `\`${machine.slice(0, 8)}\``, inline: true },
          ...(about ? [{ name: "About", value: about, inline: false }] : []),
          ...(suggestion
            ? [{ name: `Suggestion #${suggestion}`, value: `To fix it: \`select private.accept_suggestion(${suggestion}, '<dataset>', '<target id>', '<patch json>');\` or \`select private.reject_suggestion(${suggestion});\``, inline: false }]
            : []),
        ],
        timestamp: new Date().toISOString(),
      }],
    };
    if (tag) payload.applied_tags = [String(tag)];

    const form = new FormData();
    form.append("payload_json", JSON.stringify(payload));
    let n = 0;
    if (logs) form.append(`files[${n++}]`, new Blob([logs], { type: "text/plain" }), "overlay-log.txt");
    if (shot && shotType) {
      const bytes = Uint8Array.from(atob(shot.data), (c) => c.charCodeAt(0));
      if (bytes.length <= MAX_SHOT) form.append(`files[${n++}]`, new Blob([bytes], { type: shotType }), shotType === "image/png" ? "screenshot.png" : "screenshot.jpg");
    }
    const r = await fetch(`${cfg.webhook}?wait=true`, { method: "POST", body: form });
    if (!r.ok) throw new Error(`discord answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return json({ ok: true });
  } catch (err) {
    console.error(err);
    return json({ error: "Couldn't send right now. Try again later." }, 500);
  }
});
