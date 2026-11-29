// Access codes. The app asks for a code once; codes live in access-codes.json (salted SHA-256 hashes,
// so the codes themselves aren't readable in the download). Remove a code's line and ship a new
// version to revoke it: anyone who unlocked with it is asked again.
//
// This keeps casual people out, nothing more: someone determined can edit the app to skip it.
import { app } from "electron";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const SALT = "tarkov-pve-overlay:access:v1:";

/** Same rules as scripts/access-code.mjs: case, spaces and dashes don't matter. */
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

/** No codes configured = no lock. Otherwise the code saved on this PC must still be on the list. */
export function isUnlocked(hashes: string[]): boolean {
  if (!hashes.length) return true;
  try {
    if (!existsSync(savedFile())) return false;
    const saved = JSON.parse(readFileSync(savedFile(), "utf8"));
    return typeof saved?.hash === "string" && hashes.includes(saved.hash);
  } catch {
    return false;
  }
}

export function tryUnlock(code: string, hashes: string[]): boolean {
  if (normalizeCode(code).length < 4) return false;
  const h = hashCode(code);
  if (!hashes.includes(h)) return false;
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(savedFile(), JSON.stringify({ hash: h, at: Date.now() }));
  return true;
}
