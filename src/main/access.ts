// Access keys. The app asks for a key once per PC. Keys live in the overlay's Supabase database
// (private.access_keys, made with private.new_keys in the SQL editor); each key works on a set
// number of PCs, and every activation is logged (private.key_report). Only a salted SHA-256 of the
// key is ever sent or stored. access-codes.json is a bundled fallback for when the server can't be
// reached during activation.
//
// This keeps casual people out, nothing more: someone determined can edit the app to skip it.
import { app, net } from "electron";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { SUPABASE_KEY, SUPABASE_URL } from "./dbConfig";

const SALT = "tarkov-pve-overlay:access:v1:";

/** Same rules as scripts/access-code.mjs and the SQL: case, spaces and dashes don't matter. */
export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]+/g, "");
}

export function hashCode(code: string): string {
  return createHash("sha256").update(SALT + normalizeCode(code)).digest("hex");
}

export function loadCodeHashes(file = join(app.getAppPath(), "access-codes.json")): string[] {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const list = Array.isArray(raw?.codes) ? raw.codes : [];
    return list.map((c: { hash?: unknown }) => c?.hash).filter((h: unknown): h is string => typeof h === "string" && /^[0-9a-f]{64}$/.test(h));
  } catch {
    return [];
  }
}

const savedFile = () => join(app.getPath("userData"), "access.json");

function readSaved(): { hash: string; machine?: string } | null {
  try {
    const s = JSON.parse(readFileSync(savedFile(), "utf8"));
    return typeof s?.hash === "string" && /^[0-9a-f]{64}$/.test(s.hash) ? s : null;
  } catch {
    return null;
  }
}

/** A random id for this PC, so one key can't be passed around past its limit. */
export function machineId(): string {
  const file = join(app.getPath("userData"), "machine-id");
  try {
    const id = readFileSync(file, "utf8").trim();
    if (/^[0-9a-f-]{36}$/.test(id)) return id;
  } catch {
    /* first run */
  }
  const id = randomUUID();
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(file, id);
  return id;
}

export type KeyStatus = "ok" | "used" | "revoked" | "unknown";

/** Asks the server to activate (or check in) a key on this PC; null if it couldn't be reached. */
async function activateOnline(hash: string): Promise<KeyStatus | null> {
  try {
    const res = await net.fetch(`${SUPABASE_URL}/rest/v1/rpc/activate_key`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p_hash: hash, p_machine: machineId(), p_version: app.getVersion() }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const r = await res.json();
    return r === "ok" || r === "used" || r === "revoked" || r === "unknown" ? r : null;
  } catch {
    return null;
  }
}

/** A key was activated on this PC before (works offline). */
export function isUnlocked(): boolean {
  return readSaved() !== null;
}

/** Tries a typed key; returns null when it worked, else what to tell the player. */
export async function tryUnlock(code: string, hashes: string[]): Promise<string | null> {
  if (normalizeCode(code).length < 4) return "That key didn't work. Check it and try again.";
  const hash = hashCode(code);
  const status = await activateOnline(hash);
  if (status === "used") return "That key has already been used on another PC. Ask for a new one.";
  if (status === "revoked") return "That key has been turned off. Ask for a new one.";
  if (status === "unknown") return "That key didn't work. Check it and try again.";
  if (status === null && !hashes.includes(hash)) return "Couldn't reach the activation server. Check your internet and try again.";
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(savedFile(), JSON.stringify({ hash, at: Date.now(), online: status === "ok" }));
  return null;
}

/**
 * On each start: tells the server this PC is still using its key (keeps the activation log
 * current; PCs that activated before keys moved online get logged here). A revoked key is
 * forgotten, so the next start asks for a new one. Offline or any other answer changes nothing.
 */
export async function checkIn(): Promise<void> {
  const saved = readSaved();
  if (!saved) return;
  if ((await activateOnline(saved.hash)) === "revoked") rmSync(savedFile(), { force: true });
}
