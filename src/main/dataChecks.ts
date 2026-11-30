// Accuracy checks on our copy of the game data. Used by the Supabase Edge Functions (sync-data,
// wiki-watch); no Electron imports so they can be bundled for Deno and tested with node.
//
// 1. Change watch: a small fingerprint of every quest, hideout level and key lock is kept between
//    syncs. When tarkov.dev's copy changes (a quest's level, trader or hand-in items, a key losing
//    its lock), the difference goes on a review list. After a game patch that's expected; at other
//    times it's worth a look.
// 2. Price spike guard: a price that jumps or drops 5x in one hour is held at the old value until
//    the next sync confirms it (a bad flea tick shouldn't reach players).
// 3. Wiki compare: reads a quest page from the EFT wiki (giver, items to find or hand over, kill
//    counts) and lists where it disagrees with our data. Only the facts are compared; no wiki text
//    is stored.
import type { ItemIndex, PriceTable } from "./jsonData";
import type { StationInfo, TaskInfo } from "./tarkovData";

/** id → readable name and the fields we watch, each as short text. */
export type Digest = Record<string, { name: string; f: Record<string, string> }>;
export interface Change { dataset: string; target: string; name: string; change: string }

const itemList = (items: { name: string }[] | undefined, count: number | undefined, fir?: boolean) =>
  (items ?? []).map((i) => `${count ?? 1}× ${i.name}${fir ? " (FIR)" : ""}`).join(" or ");

export function taskDigest(tasks: TaskInfo[]): Digest {
  const out: Digest = {};
  for (const t of tasks) {
    if (!t?.id) continue;
    const hand = t.objectives
      .filter((o) => (o.items?.length ?? 0) > 0 && /item|give|find/i.test(o.type))
      .map((o) => itemList(o.items, o.count, o.foundInRaid))
      .filter(Boolean)
      .sort()
      .join("; ");
    const kills = t.objectives.filter((o) => o.type === "shoot").map((o) => String(o.count ?? 1)).join(", ");
    out[t.id] = {
      name: t.name,
      f: {
        level: t.minPlayerLevel != null ? String(t.minPlayerLevel) : "none",
        trader: t.trader?.name ?? "none",
        steps: String(t.objectives.filter((o) => !o.optional).length),
        items: hand || "none",
        kills: kills || "none",
        kappa: t.kappaRequired ? "yes" : "no",
      },
    };
  }
  return out;
}

export function hideoutDigest(stations: StationInfo[]): Digest {
  const out: Digest = {};
  for (const s of stations) {
    for (const l of s?.levels ?? []) {
      out[`${s.id}/${l.level}`] = {
        name: `${s.name} ${l.level}`,
        f: {
          items: l.itemRequirements.filter((r) => r.item).map((r) => `${r.count}× ${r.item!.name}`).sort().join("; ") || "none",
          stations: l.stationLevelRequirements.filter((r) => r.station).map((r) => `${r.station!.name} ${r.level}`).sort().join(", ") || "none",
          traders: l.traderRequirements.filter((r) => r.trader).map((r) => `${r.trader!.name} ${r.value ?? ""}`.trim()).sort().join(", ") || "none",
        },
      };
    }
  }
  return out;
}

/** Which maps each key opens something on, from the maps dataset's locks. */
export function lockDigest(locks: Record<string, { keyId: string }[]> | undefined, items: ItemIndex): Digest {
  const per = new Map<string, Map<string, number>>();
  for (const [map, list] of Object.entries(locks ?? {})) {
    for (const l of list ?? []) {
      if (!l?.keyId) continue;
      const m = per.get(l.keyId) ?? new Map<string, number>();
      m.set(map, (m.get(map) ?? 0) + 1);
      per.set(l.keyId, m);
    }
  }
  const out: Digest = {};
  for (const [id, m] of per) {
    out[id] = { name: items[id]?.name ?? id, f: { locks: [...m].sort().map(([map, n]) => `${map} ×${n}`).join(", ") } };
  }
  return out;
}

/**
 * What changed between two fingerprints. `added`/`removed` entries are listed too, except when the
 * old fingerprint is empty (first run). At most `limit` changes, plus one line saying how many more.
 */
export function diffDigest(dataset: string, before: Digest | null | undefined, after: Digest, limit = 150): Change[] {
  if (!before || !Object.keys(before).length) return [];
  const out: Change[] = [];
  for (const [id, a] of Object.entries(after)) {
    const b = before[id];
    if (!b) {
      out.push({ dataset, target: id, name: a.name, change: "new" });
      continue;
    }
    const diffs = Object.keys({ ...b.f, ...a.f })
      .filter((k) => (b.f[k] ?? "none") !== (a.f[k] ?? "none"))
      .map((k) => `${k}: ${b.f[k] ?? "none"} → ${a.f[k] ?? "none"}`);
    if (diffs.length) out.push({ dataset, target: id, name: a.name, change: diffs.join(" | ").slice(0, 900) });
  }
  for (const [id, b] of Object.entries(before)) if (!after[id]) out.push({ dataset, target: id, name: b.name, change: "gone" });
  if (out.length > limit) {
    const more = out.length - limit;
    return [...out.slice(0, limit), { dataset, target: "*", name: `${more} more changes`, change: `${more} more changes not listed (big update?)` }];
  }
  return out;
}

// ---- Price spike guard ---------------------------------------------------------------------------

/** An item whose price jumped: the new price we didn't use yet, and since when. */
export interface Suspect { price: number; since: number }
export interface PriceHold { id: string; name: string; was: number; now: number }

const SPIKE = 5;
/** Items cheaper than this move around a lot and don't matter much; they aren't held. */
const MIN_PRICE = 2000;
/** A spike that's still there after this long is accepted even if it moved in between. */
const MAX_HOLD_MS = 6 * 3600_000;

/**
 * Holds flea prices that moved 5x or more since the last saved price table, until the next sync
 * sees the same new price (then it's real and is used). Returns the item index to save, the
 * suspects to remember for next time and what was held.
 */
export function guardPrices(items: ItemIndex, old: PriceTable | null | undefined, suspects: Record<string, Suspect> | null | undefined, now = Date.now()) {
  const next: Record<string, Suspect> = {};
  const held: PriceHold[] = [];
  if (!old?.items) return { items, suspects: next, held };
  const out: ItemIndex = { ...items };
  for (const [id, it] of Object.entries(items)) {
    const o = old.items[id];
    if (!o) continue;
    const was = o[0] ?? o[1];
    const cur = it.avg24hPrice ?? it.lastLowPrice;
    if (!was || !cur || Math.max(was, cur) < MIN_PRICE) continue;
    const ratio = cur / was;
    if (ratio < SPIKE && ratio > 1 / SPIKE) continue;
    const s = suspects?.[id];
    const confirmed = s && cur / s.price < 2 && cur / s.price > 0.5;
    if (confirmed || (s && now - s.since > MAX_HOLD_MS)) continue;
    next[id] = { price: cur, since: s?.since ?? now };
    held.push({ id, name: it.name, was, now: cur });
    const flea = (list: IndexedItemPrice[], price: number | null) =>
      list.map((p) => (p.vendor.normalizedName === "flea-market" && price ? { ...p, priceRUB: price } : p));
    out[id] = {
      ...it,
      avg24hPrice: o[0],
      lastLowPrice: o[1],
      sellFor: flea(it.sellFor, o[0] ?? o[1]),
      buyFor: flea(it.buyFor, o[1] ?? o[0]),
    };
  }
  return { items: out, suspects: next, held };
}
type IndexedItemPrice = ItemIndex[string]["sellFor"][number];

// ---- Wiki compare --------------------------------------------------------------------------------

export interface WikiQuest {
  giver: string | null;
  /** "Find" / "Hand over" lines with an item link. */
  items: { verb: "find" | "hand over"; count: number; name: string; fir: boolean }[];
  /** Kill counts from "Eliminate N …" lines. */
  kills: number[];
}

const norm = (s: string) => s.toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9]+/g, "");

/** Reads the facts we compare from a quest page's wikitext. */
export function parseWikiQuest(text: string): WikiQuest {
  const giver = /\|\s*given by\s*=\s*\[\[([^\]|]+)/i.exec(text)?.[1]?.trim() ?? null;
  const sec = /==\s*Objectives\s*==([\s\S]*?)(?:\n==[^=]|$)/i.exec(text)?.[1] ?? "";
  const items: WikiQuest["items"] = [];
  const kills: number[] = [];
  for (const line of sec.split("\n")) {
    if (!/^\s*\*/.test(line)) continue;
    const kill = /\b(?:Eliminate|Kill)\s+(\d+)\b/i.exec(line);
    if (kill) kills.push(Number(kill[1]));
    const m = /\b(Find|Hand over|Handover|Obtain)\s+(\d+)\s*(?:×|x)?\s*\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/i.exec(line);
    if (m) items.push({ verb: /find|obtain/i.test(m[1]) ? "find" : "hand over", count: Number(m[2]), name: m[3].trim(), fir: /in raid/i.test(line) });
  }
  return { giver, items, kills };
}

/** Where the wiki and our quest disagree, in short sentences. Empty when they agree (or can't be compared). */
export function compareWikiQuest(wiki: WikiQuest, task: TaskInfo): string[] {
  const out: string[] = [];
  if (wiki.giver && task.trader?.name && norm(wiki.giver) !== norm(task.trader.name)) out.push(`wiki: given by ${wiki.giver}, we have ${task.trader.name}`);
  for (const w of wiki.items) {
    const want = norm(w.name);
    const ours = task.objectives.filter((o) => (o.items ?? []).some((i) => norm(i.name) === want || norm(i.shortName) === want));
    if (!ours.length) continue;
    if (!ours.some((o) => (o.count ?? 1) === w.count)) out.push(`wiki: ${w.verb} ${w.count}× ${w.name}, we have ${ours.map((o) => o.count ?? 1).join("/")}×`);
    else if (w.verb === "find" && w.fir && !ours.some((o) => o.foundInRaid)) out.push(`wiki: ${w.name} must be found in raid, we don't say so`);
  }
  const shoot = task.objectives.filter((o) => o.type === "shoot");
  if (wiki.kills.length === 1 && shoot.length === 1 && (shoot[0].count ?? 1) !== wiki.kills[0]) out.push(`wiki: eliminate ${wiki.kills[0]}, we have ${shoot[0].count ?? 1}`);
  return out;
}
