// Send feedback: posts the form to the overlay's Supabase Edge Function "feedback", which forwards it to
// the owner's Discord forum. The Discord webhook never ships with the app.
import { app, net } from "electron";
import { promises as fs } from "node:fs";
import { extname } from "node:path";
import { SUPABASE_URL, SUPABASE_KEY } from "./dbConfig";
import { machineId } from "./access";
import type { FeedbackInput, FeedbackResult } from "../shared/types";

const MAX_SHOT = 7_000_000;

export async function readShot(path: string): Promise<{ type: string; data: string } | string> {
  const ext = extname(path).toLowerCase();
  const type = ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : null;
  if (!type) return "Pick a PNG or JPG picture.";
  const st = await fs.stat(path).catch(() => null);
  if (!st?.isFile()) return "That file is gone.";
  if (st.size > MAX_SHOT) return "That picture is too big (7 MB at most).";
  return { type, data: (await fs.readFile(path)).toString("base64") };
}

export async function sendFeedback(
  input: FeedbackInput,
  shot: { type: string; data: string } | null,
  diag: string | null,
): Promise<FeedbackResult> {
  const type = ["bug", "idea", "data"].includes(input.type) ? input.type : null;
  const message = String(input.message ?? "").trim();
  if (!type) return { ok: false, error: "Pick Bug, Idea or Wrong data." };
  if (message.length < 5) return { ok: false, error: "Write a little more about it." };
  try {
    const r = await net.fetch(`${SUPABASE_URL}/functions/v1/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
      body: JSON.stringify({
        type,
        message: message.slice(0, 1500),
        name: String(input.name ?? "").trim().slice(0, 40),
        about: type === "data" ? String(input.about ?? "").trim().slice(0, 120) || undefined : undefined,
        version: app.getVersion(),
        machine: machineId(),
        logs: diag ?? undefined,
        screenshot: shot ?? undefined,
      }),
      signal: AbortSignal.timeout(45_000),
    });
    const body = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (r.ok && body.ok) return { ok: true };
    return { ok: false, error: body.error ?? `Couldn't send (error ${r.status}).` };
  } catch {
    return { ok: false, error: "Couldn't reach the server. Check your internet and try again." };
  }
}
