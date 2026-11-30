// Renderer: draws the panels. Plain browser script; talks to the main process only via window.overlay.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const panels = $("panels");
const pricePanel = $("price");
const input = $<HTMLInputElement>("q");
const resultEl = $("result");
const altsEl = $("alts");
const updatedEl = $("updated");
const sourceEl = $("source");

const rub = (n: number | null | undefined) => (n == null ? "—" : `₽ ${Math.round(n).toLocaleString("en-US")}`);

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

// ---- Tarkov clock -------------------------------------------------------------------------
// In-game time runs 7x real time, offset to Moscow (UTC+3). The two values are the two
// times you can pick when choosing a raid. Same formula tarkov.dev uses.
function tarkovTime(left: boolean): string {
  const hour = 3600_000;
  const t = (3 * hour + Date.now() * 7) % (24 * hour);
  const d = new Date(left ? t : t + 12 * hour);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
function tickClock() {
  $("clock-left").textContent = tarkovTime(true);
  $("clock-right").textContent = tarkovTime(false);
}
setInterval(tickClock, 1000);
tickClock();

// ---- Price check --------------------------------------------------------------------------
let lastResult: PriceSearchResult | null = null;
let searchSeq = 0;
let debounce: number | undefined;

function renderItem(it: PriceItem): string {
  const icon = it.iconLink ? `<img src="${esc(it.iconLink)}" alt="">` : `<span class="sub">${esc(it.shortName)}</span>`;
  const place =
    it.bestPlace === "flea"
      ? `<span class="g">Flea${it.bestPlaceMargin ? ` (+${rub(it.bestPlaceMargin)})` : ""}</span>`
      : it.bestPlace === "trader" && it.bestTrader
        ? `<span class="g">${esc(it.bestTrader.name)}${it.bestPlaceMargin ? ` (+${rub(it.bestPlaceMargin)})` : ""}</span>`
        : `<span class="k">Can't be sold</span>`;
  const quests = it.questNames.length
    ? `<span class="t" title="${esc(it.questNames.join(", "))}">${it.questNames.length} quest${it.questNames.length > 1 ? "s" : ""}: ${esc(it.questNames.slice(0, 2).join(", "))}${it.questNames.length > 2 ? "…" : ""}</span>`
    : `<span class="k">Not needed</span>`;
  return `${keepBlock(it)}
    <div class="item">
      <div class="slot">${icon}</div>
      <div><div class="name">${esc(it.name)}</div><div class="sub">${it.width}x${it.height} · ${it.width * it.height} slot${it.width * it.height > 1 ? "s" : ""}</div></div>
    </div>
    <div class="pb">
      <div class="row"><span class="k">PVE flea, 24h avg</span><span class="num big">${rub(it.fleaPrice)}</span></div>
      <div class="row"><span class="k">Per slot</span><span class="num">${rub(it.perSlot)}</span></div>${
        it.fleaFee && it.fleaPrice && currentSettings?.show.fleaFee !== false
          ? `<div class="row"><span class="k">Flea fee · you get</span><span class="num">${rub(it.fleaFee)} · <span class="g">${rub(it.fleaPrice - it.fleaFee)}</span></span></div>`
          : ""
      }
      <div class="row"><span class="k">Best trader</span><span class="num">${it.bestTrader ? `${esc(it.bestTrader.name)} · ${rub(it.bestTrader.price)}` : "—"}</span></div>
      <div class="row"><span class="k">Best place to sell</span>${place}</div>
      <div class="row"><span class="tag">Quests</span>${quests}</div>
    </div>${it.ammo ? ammoBlock(it.ammo, it.id) : ""}${barterBlock(it)}`;
}

/** The keep-or-sell flag at the top of an item. */
function keepBlock(it: PriceItem): string {
  const k = it.keep;
  if (!k) return "";
  const label = { tracked: "Tracked quest", hideout: "Hideout", squad: "Squad", kappa: "Kappa", quest: "Quest" } as const;
  const lines = k.reasons
    .slice(0, 4)
    .map((r) => `<div class="kr ${r.kind}"><span class="k">${label[r.kind]}</span><span>${esc(r.text)}</span><span class="num">×${r.count}${r.fir ? " FIR" : ""}</span></div>`)
    .join("");
  const more = k.reasons.length > 4 ? `<div class="kr"><span class="k">+${k.reasons.length - 4} more</span></div>` : "";
  const head =
    k.verdict === "keep"
      ? `KEEP${k.total ? ` · need ${k.total}` : ""}`
      : k.verdict === "maybe"
        ? "KEEP? · only untracked quests"
        : "SELL · nothing you track needs it";
  return `<div class="keep v-${k.verdict}"><b>${head}</b>${lines}${more}</div>`;
}

function ammoBlock(a: AmmoStats, selfId: string): string {
  const dmg = a.totalDamage !== a.damage ? `${a.totalDamage} <span class="sub">(${a.totalDamage / a.damage}×${a.damage})</span>` : String(a.damage);
  const classes = [1, 2, 3, 4, 5, 6]
    .map((c) => `<i class="${c <= a.goodVsClass ? "ok" : c === a.goodVsClass + 1 ? "meh" : ""}">${c}</i>`)
    .join("");
  const same = a.sameCaliber
    .map(
      (r) => `<div class="arow${r.id === selfId ? " self" : ""}"><span>${esc(r.name)}</span><span class="num">${r.pen}</span><span class="num">${r.damage}</span><span class="num">${r.price ? rub(r.price) : "—"}</span></div>`,
    )
    .join("");
  return `<div class="pb sect">
      <div class="row"><span class="tag">Ammo</span><span class="sub">${esc(a.caliber)}${a.tracer ? " · tracer" : ""}${a.speed ? ` · ${a.speed} m/s` : ""}</span></div>
      <div class="astats">
        <div><span class="k">Pen</span><b class="num">${a.pen}</b></div>
        <div><span class="k">Damage</span><b class="num">${dmg}</b></div>
        <div><span class="k">Armor dmg</span><b class="num">${a.armorDamage}%</b></div>
        <div><span class="k">Frag</span><b class="num">${a.frag}%</b></div>
      </div>
      <div class="row"><span class="k">Armor class it handles</span><span class="classes" title="Rough guide: pen of 10 × class or more">${classes}</span></div>
      ${same ? `<div class="arow head"><span>Same caliber</span><span>Pen</span><span>Dmg</span><span>Price</span></div>${same}` : ""}
    </div>`;
}

function barterBlock(it: PriceItem): string {
  if (!it.barters.length) return "";
  const line = (b: BarterOffer) => {
    const gain = b.value != null && b.cost != null ? b.value - b.cost : null;
    const verdict =
      gain == null ? "" : b.kind === "get"
        ? gain > 0 ? `<span class="g">saves ${rub(gain)}</span>` : `<span class="k">flea is cheaper</span>`
        : gain > 0 ? `<span class="g">+${rub(gain)}</span>` : `<span class="k">${rub(gain)}</span>`;
    const what = b.kind === "get" ? `${esc(b.give)} <span class="k">→</span> ${esc(b.get)}` : `${esc(b.give)} <span class="k">→</span> ${esc(b.get)}`;
    return `<div class="barter"><div class="row"><span>${esc(b.trader)} <span class="t">LL${b.level}</span>${b.unlock ? ` <span class="sub">· after ${esc(b.unlock)}</span>` : ""}</span>${verdict}</div>
      <div class="items">${what}</div></div>`;
  };
  const gets = it.barters.filter((b) => b.kind === "get");
  const uses = it.barters.filter((b) => b.kind === "use");
  return `<div class="pb sect">
      ${gets.length ? `<div class="row"><span class="tag">Barter for it</span></div>${gets.map(line).join("")}` : ""}
      ${uses.length ? `<div class="row"${gets.length ? ' style="margin-top:calc(var(--u)*6)"' : ""}><span class="tag">Trade it in</span></div>${uses.map(line).join("")}` : ""}
    </div>`;
}

function showResult(res: PriceSearchResult, selected = 0) {
  lastResult = res;
  if (!res.items.length) {
    resultEl.innerHTML = res.error
      ? `<div class="msg">Couldn't reach tarkov.dev: ${esc(res.error)}</div>`
      : res.query.length >= 2 ? `<div class="msg">No items match “${esc(res.query)}”.</div>` : "";
    altsEl.innerHTML = "";
    updatedEl.textContent = "";
    return;
  }
  const top = res.items[selected];
  resultEl.innerHTML = renderItem(top);
  altsEl.innerHTML = res.items
    .map((it, i) => (i === selected ? "" : `<button class="alt" data-i="${i}"><span>${esc(it.name)}</span><span class="num">${rub(it.fleaPrice)}</span></button>`))
    .join("");
  sourceEl.textContent = res.error ? "Offline · showing cached prices" : "PVE prices from tarkov.dev";
  updatedEl.textContent = top.updated ? `updated ${ago(top.updated)}` : "";
}

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
}

altsEl.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".alt");
  if (b && lastResult) showResult(lastResult, Number(b.dataset.i));
});

input.addEventListener("input", () => {
  window.clearTimeout(debounce);
  debounce = window.setTimeout(async () => {
    const seq = ++searchSeq;
    const res = await window.overlay.searchPrices(input.value);
    if (seq === searchSeq) showResult(res); // ignore answers to older keystrokes
  }, 250);
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!pricePanel.hidden) window.overlay.closePriceCheck();
  if (!$("qpick").hidden) window.overlay.closeQuestPicker();
  if (!$("ammo").hidden) window.overlay.closeAmmoChart();
});

window.overlay.onPriceCheck((open) => {
  pricePanel.hidden = !open;
  renderTracker();
  if (open) {
    input.focus();
    input.select();
  }
});

window.overlay.onTogglePanels((visible) => {
  panels.hidden = !visible;
});

// ---- Raid state from the game logs ---------------------------------------------------------
let raid: RaidState | null = null;
let bannerTimer: number | undefined;

const mmss = (sec: number) => {
  sec = Math.max(0, sec);
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
};

function renderRaid() {
  const mapEl = $("map");
  const line = $("raidline");
  const status = $("status");
  if (!raid) return;

  if (raid.sessionMode !== "unknown") $("mode").textContent = raid.sessionMode === "pve" ? "PVE" : "PVP";

  if (!raid.logsFound) {
    mapEl.textContent = "No raid";
    line.hidden = true;
    status.textContent = "Game logs not found · see README";
    return;
  }

  const active = raid.phase !== "idle" && raid.phase !== "ended";
  mapEl.textContent = active && raid.mapName ? raid.mapName : "No raid";
  status.textContent = (
    {
      idle: "In menus",
      loading: "Loading map…",
      matching: "Matching…",
      starting: "Raid starting",
      "in-raid": "In raid",
      ended: "Raid over",
    } as const
  )[raid.phase];

  if (raid.logWarning) status.textContent = "⚠ Logs changed?";
  if (raid.logWarning && raid.phase !== "in-raid") {
    line.hidden = false;
    line.innerHTML = `<div class="row warn">${esc(raid.logWarning)}</div>`;
  } else if (raid.phase === "in-raid" && raid.startedAt) {
    line.hidden = false;
    line.innerHTML = `<div class="row"><span class="k">Time in raid</span><span class="num big">${mmss(Math.max(0, (Date.now() - raid.startedAt) / 1000))}</span></div>`;
  } else if (raid.phase === "ended" && raid.mapName) {
    const dur = raid.startedAt && raid.endedAt ? mmss((raid.endedAt - raid.startedAt) / 1000) : "—";
    line.hidden = false;
    line.innerHTML = `<div class="row"><span class="k">Last raid</span><span>${esc(raid.mapName)}</span></div>
      <div class="row"><span class="k">Queue · load · raid</span><span class="num">${raid.queueSeconds != null ? mmss(raid.queueSeconds) : "—"} · ${raid.loadSeconds != null ? mmss(raid.loadSeconds) : "—"} · ${dur}</span></div>`;
  } else {
    line.hidden = true;
  }
}

function showBanner(s: RaidState) {
  const banner = $("banner");
  const mode = s.sessionMode === "pve" ? "PVE" : s.sessionMode === "regular" ? "PVP" : "";
  const load = s.loadSeconds != null ? ` · map loaded in <span class="num">${Math.round(s.loadSeconds)} s</span>` : "";
  banner.innerHTML = `<span class="t">Detected</span> · ${esc(s.mapName ?? "Unknown map")}${mode ? ` · ${mode}` : ""}${load}`;
  banner.hidden = false;
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => (banner.hidden = true), 8000);
}

function onRaid(next: RaidState, initial = false) {
  const prev = raid;
  raid = next;
  if (!initial && prev) {
    const a = currentSettings?.alerts;
    const matched = next.queueSeconds != null && next.queueSeconds !== prev.queueSeconds;
    if (next.phase === "starting" && prev.phase !== "starting") {
      if (a?.raidStarting) chime("start");
    } else if (matched && a?.matchFound) chime("match");
    if (next.raidId !== prev.raidId || next.mapKey !== prev.mapKey) trail = null;
  }
  // Banner when a map finishes loading (or the real map name arrives), not on startup catch-up.
  const loadedNow = next.phase === "matching" && next.mapName && (prev?.phase !== "matching" || prev?.mapName !== next.mapName);
  if (!initial && loadedNow && currentSettings?.show.banner !== false) showBanner(next);
  renderRaid();
  renderMap();
  renderTracker();
}

window.overlay.getRaidState().then((s) => s && onRaid(s, true));

// ---- Alert chimes (WebAudio; no sound files) ---------------------------------------------------
let audio: AudioContext | null = null;
function chime(kind: "match" | "start" | "scav" | "test") {
  const vol = Math.max(0, Math.min(1, currentSettings?.alerts.volume ?? 0.6));
  if (!vol) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const notes = { match: [660, 880], start: [880, 660, 880], scav: [523, 659, 784], test: [660, 880] }[kind];
    notes.forEach((f, i) => {
      const t = audio!.currentTime + i * 0.16;
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25 * vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(audio!.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
  } catch (err) {
    console.warn("Chime:", err);
  }
}

// ---- On-screen notices (failed quest to restart, …) --------------------------------------------
let noticeTimer: number | undefined;
window.overlay.onNotify((n) => {
  if (n.kind === "test-sound") return chime("test");
  const el = $("notice");
  el.innerHTML = `<span class="${n.kind === "quest-failed" ? "bad" : "t"}">${n.kind === "quest-failed" ? "Quest failed" : "Note"}</span> · ${esc(n.text)}`;
  el.hidden = false;
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (el.hidden = true), 15_000);
});

// ---- Scav cooldown on the status strip --------------------------------------------------------
let scavReadyAt: number | null = null;
function renderScav() {
  const el = $("scavline");
  if (!scavReadyAt || currentSettings?.show.scavTimer === false) {
    if (scavReadyAt && scavReadyAt <= Date.now()) {
      scavReadyAt = null;
      if (currentSettings?.alerts.scavReady) chime("scav");
    }
    el.hidden = true;
    return;
  }
  const left = (scavReadyAt - Date.now()) / 1000;
  if (left <= 0) {
    scavReadyAt = null;
    el.hidden = true;
    if (currentSettings?.alerts.scavReady) chime("scav");
    return;
  }
  el.hidden = false;
  el.innerHTML = `<span class="k">Scav ready in</span><span class="num">${left >= 3600 ? `${Math.floor(left / 3600)}:` : ""}${mmss(left % 3600)}</span>`;
}
window.overlay.getScavReady().then((at) => {
  scavReadyAt = at;
  renderScav();
});
window.overlay.onScavReady((at) => {
  scavReadyAt = at;
  renderScav();
});
setInterval(renderScav, 1000);
window.overlay.onRaidState((s) => onRaid(s, raid === null));
setInterval(() => raid?.phase === "in-raid" && renderRaid(), 1000);

// ---- Map (F6): mini map / full map from screenshot positions ----------------------------------
let fix: PlayerFix | null = null;
/** Where you took position screenshots this raid, oldest first (Settings → Map → route trail). */
let trail: { key: string; pts: [number, number][] } | null = null;

function addToTrail(f: PlayerFix) {
  const key = f.mapKey ?? activeMapKey();
  if (!key || raid?.phase !== "in-raid" || (raid.startedAt && f.at < raid.startedAt)) return;
  if (trail?.key !== key) trail = { key, pts: [] };
  trail.pts.push([f.x, f.z]);
  if (trail.pts.length > 200) trail.pts.shift();
}

function placeTrail(layer: HTMLElement, cfg: Cfg, box: ReturnType<typeof mapBox>, k: number, key: string, w: number, h: number) {
  if (currentSettings?.minimap.trail === false || trail?.key !== key || trail.pts.length < 2) return;
  const pts = trail.pts.map(([x, z]) => {
    const [px, py] = project(cfg, x, z);
    return `${((px - box.minX) * k).toFixed(1)},${((py - box.minY) * k).toFixed(1)}`;
  });
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "trail");
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  const line = document.createElementNS(NS, "polyline");
  line.setAttribute("points", pts.join(" "));
  svg.appendChild(line);
  layer.appendChild(svg);
}
let mapMode: MinimapMode = "off";
let fullZoom = 1;
let fullCenter: [number, number] | null = null;
/** The full map as last drawn. k0 = pixels per map unit at 1×; lw/lh = map layer size at 1×. */
let fullView: { tx: number; ty: number; k0: number; zoom: number; W: number; H: number; minX: number; minY: number; lw: number; lh: number } | null = null;
let assets: MapAssets | null = null;
let assetsKey: string | null = null;
let assetsLoading: string | null = null;
let currentSettings: Settings | null = null;
/** One SVG element per container, rebuilt only when the map changes. */
const svgFor = new Map<HTMLElement, { key: string; layer: HTMLDivElement }>();

type Cfg = MapAssets["config"];

// project(), mapBox(), arrowDeg(), panOffset() and zoomAround() live in mapMath.ts.

/** Parses tarkov.dev's SVG, strips anything active, and shows only the ground layer. */
function buildSvg(markup: string, baseLayer: string): SVGSVGElement | null {
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const root = doc.documentElement;
  if (root.nodeName !== "svg") return null;
  root.querySelectorAll("script, foreignObject, iframe").forEach((n) => n.remove());
  root.querySelectorAll("*").forEach((el) => {
    for (const a of [...el.attributes]) if (a.name.toLowerCase().startsWith("on")) el.removeAttribute(a.name);
  });
  for (const g of [...root.children]) {
    if (g.nodeName !== "g" || !g.id) continue;
    if (g.id !== baseLayer && g.getAttribute("data-keep-with-group") !== baseLayer) g.classList.add("hidden-layer");
  }
  root.setAttribute("width", "100%");
  root.setAttribute("height", "100%");
  return document.importNode(root, true) as unknown as SVGSVGElement;
}

const ME_SVG = `<svg viewBox="-15 -15 30 30" aria-hidden="true"><path d="M0 0L-12 -24A27 27 0 0 1 12 -24Z" fill="rgba(207,201,180,.30)"/><circle r="5" fill="#e9e4d0" stroke="#0c0d0c" stroke-width="1.6"/></svg>`;

function nearestExtract(a: MapAssets, f: PlayerFix) {
  let best: { name: string; dist: number } | null = null;
  for (const e of a.extracts) {
    if (e.faction === "scav") continue;
    const dist = Math.hypot(e.x - f.x, e.z - f.z);
    if (!best || dist < best.dist) best = { name: e.name, dist };
  }
  return best;
}

type Spot = { x: number; z: number; quest: string; step: string };

/** Open steps of tracked quests that happen at a known spot on this map. */
function questSpots(key: string): Spot[] {
  if (currentSettings?.minimap.questMarkers === false || !questsData) return [];
  const out: Spot[] = [];
  for (const q of questsData.quests) {
    if (!q.tracked) continue;
    for (const st of q.steps) {
      if (st.done) continue;
      for (const s of st.spots) if (s.mapKey === key) out.push({ x: s.x, z: s.z, quest: q.name, step: st.text });
    }
  }
  return out;
}

function nearestSpot(spots: Spot[], f: PlayerFix) {
  let best: (Spot & { dist: number }) | null = null;
  for (const s of spots) {
    const dist = Math.hypot(s.x - f.x, s.z - f.z);
    if (!best || dist < best.dist) best = { ...s, dist };
  }
  return best;
}

function placeSpots(layer: HTMLElement, cfg: Cfg, box: ReturnType<typeof mapBox>, k: number, spots: Spot[], labels: boolean, nearest: Spot | null) {
  for (const s of spots) {
    const [sx, sy] = project(cfg, s.x, s.z);
    const m = document.createElement("div");
    m.className = "qspot" + (nearest && s.x === nearest.x && s.z === nearest.z ? " near" : "");
    m.style.left = `${(sx - box.minX) * k}px`;
    m.style.top = `${(sy - box.minY) * k}px`;
    m.title = `${s.quest}: ${s.step}`;
    if (labels) m.innerHTML = `<span>${esc(s.quest)}</span>`;
    layer.appendChild(m);
  }
}

type BossSpot = { x: number; z: number; zone: string; bosses: string };

/** Boss spawn spots on this map; bosses sharing a zone become one marker. */
function bossSpots(a: MapAssets): BossSpot[] {
  if (currentSettings?.minimap.bossMarkers === false) return [];
  const byZone = new Map<string, { x: number; z: number; zone: string; list: string[] }>();
  for (const b of a.bosses ?? []) {
    const id = `${Math.round(b.x)}|${Math.round(b.z)}`;
    const e = byZone.get(id) ?? { x: b.x, z: b.z, zone: b.zone, list: [] };
    e.list.push(`${b.name} ${Math.round(b.chance * 100)}%`);
    byZone.set(id, e);
  }
  return [...byZone.values()].map((e) => ({ x: e.x, z: e.z, zone: e.zone, bosses: e.list.join(", ") }));
}

const SKULL_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5C5.3 1.5 2 4.7 2 9c0 2.5 1.1 4.3 2.8 5.3V17a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-2.7C16.9 13.3 18 11.5 18 9c0-4.3-3.3-7.5-8-7.5Z" fill="#c9473a" stroke="#0c0d0c" stroke-width="1.4"/><circle cx="6.9" cy="9.6" r="2" fill="#0c0d0c"/><circle cx="13.1" cy="9.6" r="2" fill="#0c0d0c"/><path d="M10 11.8l-1.2 2h2.4Z" fill="#0c0d0c"/></svg>`;

function placeBosses(layer: HTMLElement, cfg: Cfg, box: ReturnType<typeof mapBox>, k: number, spots: BossSpot[], labels: boolean) {
  for (const s of spots) {
    const [sx, sy] = project(cfg, s.x, s.z);
    const m = document.createElement("div");
    m.className = "boss";
    m.style.left = `${(sx - box.minX) * k}px`;
    m.style.top = `${(sy - box.minY) * k}px`;
    m.title = `${s.bosses} (${s.zone})`;
    m.innerHTML = SKULL_SVG + (labels ? `<span>${esc(s.bosses)}</span>` : "");
    layer.appendChild(m);
  }
}

const MINE_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 18.5 17.5H1.5Z" fill="#e0a43a" stroke="#0c0d0c" stroke-width="1.4" stroke-linejoin="round"/><circle cx="10" cy="12.6" r="3" fill="#0c0d0c"/><path d="M10 7.2v2.4M6.4 9.4l1.4 1.3M13.6 9.4l-1.4 1.3" stroke="#0c0d0c" stroke-width="1.4" stroke-linecap="round"/></svg>`;

const SCOPE_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="#d9d4c3" stroke="#0c0d0c" stroke-width="1.4"/><circle cx="10" cy="10" r="4.2" fill="none" stroke="#b8322a" stroke-width="1.4"/><path d="M10 1.5v5M10 13.5v5M1.5 10h5M13.5 10h5" stroke="#0c0d0c" stroke-width="1.4"/></svg>`;

const ZONES = {
  mine: { svg: MINE_SVG, title: "Minefield", setting: "mineMarkers" },
  sniper: { svg: SCOPE_SVG, title: "Scav sniper area", setting: "sniperMarkers" },
} as const;

/** Minefields or sniper areas: a hatched outline, plus an icon where the area is big enough to hold one. */
function placeZones(kind: keyof typeof ZONES, layer: HTMLElement, cfg: Cfg, box: ReturnType<typeof mapBox>, k: number, zones: MapAssets["mines"] | undefined, w: number, h: number) {
  const z = ZONES[kind];
  if (currentSettings?.minimap[z.setting] === false || !zones?.length) return;
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", `zones ${kind}`);
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.innerHTML = `<defs><pattern id="hatch-${kind}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.2" height="6" class="hatch"/></pattern></defs>`;
  for (const m of zones) {
    const pts = m.outline.map(([x, zz]) => {
      const [sx, sy] = project(cfg, x, zz);
      return [(sx - box.minX) * k, (sy - box.minY) * k];
    });
    const poly = document.createElementNS(NS, "polygon");
    poly.setAttribute("points", pts.map((p) => p.join(",")).join(" "));
    poly.setAttribute("fill", `url(#hatch-${kind})`);
    svg.appendChild(poly);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    if (Math.max(...xs) - Math.min(...xs) < 14 && Math.max(...ys) - Math.min(...ys) < 14) continue;
    const [cx, cy] = project(cfg, m.x, m.z);
    const icon = document.createElement("div");
    icon.className = `zicon ${kind}`;
    icon.title = z.title;
    icon.style.left = `${(cx - box.minX) * k}px`;
    icon.style.top = `${(cy - box.minY) * k}px`;
    icon.innerHTML = z.svg;
    layer.appendChild(icon);
  }
  layer.appendChild(svg);
}

const LOOT_ICON: Record<MapAssets["loot"][number]["kind"], string> = { safe: "$", pc: "PC", stash: "◇", med: "+", weapon: "W" };

/** Loot containers the player picked in Settings (full map: all; minimap: same, smaller). */
function placeLoot(layer: HTMLElement, cfg: Cfg, box: ReturnType<typeof mapBox>, k: number, loot: MapAssets["loot"] | undefined) {
  const on = currentSettings?.minimap.loot;
  if (!loot?.length || !on) return;
  for (const l of loot) {
    if (!on[l.kind]) continue;
    const [sx, sy] = project(cfg, l.x, l.z);
    const m = document.createElement("div");
    m.className = `loot ${l.kind}`;
    m.style.left = `${(sx - box.minX) * k}px`;
    m.style.top = `${(sy - box.minY) * k}px`;
    m.title = l.name;
    m.textContent = LOOT_ICON[l.kind];
    layer.appendChild(m);
  }
}

/** Short names of keys the tracked quests' open steps need. */
function questKeyNames(): Set<string> {
  const out = new Set<string>();
  for (const q of questsData?.quests ?? []) {
    if (!q.tracked) continue;
    for (const st of q.steps) if (!st.done) for (const alts of st.keys) for (const k of alts) out.add(k.toLowerCase());
  }
  return out;
}

/** Locked doors: a key icon; marked rooms red, doors a tracked quest needs gold and labelled. */
function placeLocks(layer: HTMLElement, cfg: Cfg, box: ReturnType<typeof mapBox>, k: number, locks: MapAssets["locks"] | undefined, labels: boolean) {
  if (currentSettings?.minimap.keyMarkers === false || !locks?.length) return;
  const need = questKeyNames();
  for (const l of locks) {
    const quest = need.has(l.keyShort.toLowerCase()) || need.has(l.keyName.toLowerCase());
    const [sx, sy] = project(cfg, l.x, l.z);
    const m = document.createElement("div");
    m.className = "lock" + (l.marked ? " marked" : "") + (quest ? " quest" : "");
    m.style.left = `${(sx - box.minX) * k}px`;
    m.style.top = `${(sy - box.minY) * k}px`;
    m.title = `${l.keyName}${quest ? " (tracked quest)" : ""}`;
    m.innerHTML = KEY_SVG + (labels && (quest || l.marked) ? `<span>${esc(l.keyShort)}</span>` : "");
    layer.appendChild(m);
  }
}

const KEY_SHAPE = `<circle cx="6.5" cy="10" r="4" fill="none"/><path d="M10.5 10h8M15.5 10v3.5M18 10v2.5" fill="none" stroke-linecap="round"/>`;
const KEY_SVG = `<svg viewBox="0 0 20 20" aria-hidden="true"><g stroke="#000" stroke-width="4.4" stroke-opacity=".85">${KEY_SHAPE}</g><g stroke="currentColor" stroke-width="2.4">${KEY_SHAPE}</g></svg>`;

/** "Reshala 75% · Knight 25%": each boss once, at its best chance. */
function bossSummary(a: MapAssets): string {
  const best = new Map<string, number>();
  for (const b of a.bosses ?? []) best.set(b.name, Math.max(best.get(b.name) ?? 0, b.chance));
  return [...best].sort((x, y) => y[1] - x[1]).map(([n, c]) => `${esc(n)} ${Math.round(c * 100)}%`).join(" · ");
}

function activeMapKey(): string | null {
  return fix?.mapKey ?? raid?.mapKey ?? null;
}

async function ensureAssets(key: string) {
  if (assetsKey === key || assetsLoading === key) return;
  assetsLoading = key;
  const a = await window.overlay.getMapAssets(key);
  assetsLoading = null;
  assets = a;
  assetsKey = key;
  renderMap();
}

/** Puts the map art into a viewport, sized w×h px, and returns its layer. */
function mapLayer(view: HTMLElement, a: MapAssets, w: number, h: number): HTMLDivElement {
  let entry = svgFor.get(view);
  if (!entry || entry.key !== a.config.key) {
    view.innerHTML = "";
    const layer = document.createElement("div");
    layer.className = "maplayer";
    const svg = a.svg ? buildSvg(a.svg, a.config.svgLayer) : null;
    if (svg) layer.appendChild(svg);
    view.appendChild(layer);
    entry = { key: a.config.key, layer };
    svgFor.set(view, entry);
  }
  const layer = entry.layer;
  layer.style.width = `${w}px`;
  layer.style.height = `${h}px`;
  layer.querySelectorAll(".exfil, .me, .qspot, .boss, .zicon, svg.zones, .loot, .lock").forEach((n) => n.remove());
  view.querySelectorAll(":scope > .me, :scope > .nomap").forEach((n) => n.remove());
  return layer;
}

function noMap(view: HTMLElement, text: string) {
  svgFor.delete(view);
  view.innerHTML = `<div class="nomap">${esc(text)}</div>`;
}

function ageText(): string {
  return fix ? `fix ${mmss((Date.now() - fix.at) / 1000)} ago` : "no fix yet";
}

function renderMap() {
  const mini = $("mini");
  const full = $("full");
  mini.hidden = mapMode !== "mini";
  full.hidden = mapMode !== "full";
  if (mapMode === "off") return;

  const key = activeMapKey();
  const view = $(mapMode === "mini" ? "mini-view" : "full-view");
  // A fix taken before the logs named the map belongs to the current raid's map.
  const hasFix = !!fix && (fix.mapKey ?? key) === key;

  if (mapMode === "mini") {
    $("mini-left").textContent = raid?.phase === "in-raid" && raid.startedAt ? mmss(Math.max(0, (Date.now() - raid.startedAt) / 1000)) : (raid?.mapName ?? "");
    $("mini-right").innerHTML = "";
    $("mini-age").textContent = hasFix ? ageText() : "";
    $("mini-quest").innerHTML = "";
  } else {
    $("full-title").textContent = assets?.config.name ?? raid?.mapName ?? "Map";
    $("full-age").textContent = (fullZoom > 1 ? `${fullZoom.toFixed(fullZoom % 1 ? 1 : 0)}× · ` : "") + (hasFix ? ageText() : "");
    $("full-ext").textContent = "";
    $("full-quest").innerHTML = "";
    $("full-quest").hidden = true;
    $("full-bosses").hidden = true;
  }

  if (!key) return noMap(view, "Start a raid so the overlay knows the map.");
  if (assetsKey !== key) {
    void ensureAssets(key);
    return noMap(view, "Loading map…");
  }
  if (!assets) return noMap(view, "No map art for this map yet.");
  if (!assets.svg) return noMap(view, "Couldn't download the map from tarkov.dev.");

  const cfg = assets.config;
  const box = mapBox(cfg);
  const near = hasFix ? nearestExtract(assets, fix!) : null;
  const spots = questSpots(key);
  const nearQ = hasFix ? nearestSpot(spots, fix!) : null;
  const bosses = bossSpots(assets);

  if (mapMode === "mini") {
    if (!hasFix) return noMap(view, "Press your screenshot key to place yourself.");
    const V = view.clientWidth || 170;
    const k = V / 2 / ((currentSettings?.minimap.radiusMeters ?? 120) * cfg.transform[0]);
    const layer = mapLayer(view, assets, box.w * k, box.h * k);
    const [px, py] = project(cfg, fix!.x, fix!.z);
    const lx = (px - box.minX) * k;
    const ly = (py - box.minY) * k;
    layer.style.transform = `translate(${V / 2 - lx}px, ${V / 2 - ly}px)`;
    for (const e of assets.extracts) {
      if (e.faction === "scav") continue;
      const [ex, ey] = project(cfg, e.x, e.z);
      const dot = document.createElement("div");
      dot.className = "exfil" + (near && e.name === near.name ? " near" : "");
      dot.style.left = `${(ex - box.minX) * k}px`;
      dot.style.top = `${(ey - box.minY) * k}px`;
      layer.appendChild(dot);
    }
    placeTrail(layer, cfg, box, k, key, box.w * k, box.h * k);
    placeZones("sniper", layer, cfg, box, k, assets.snipers, box.w * k, box.h * k);
    placeZones("mine", layer, cfg, box, k, assets.mines, box.w * k, box.h * k);
    placeLoot(layer, cfg, box, k, assets.loot);
    placeLocks(layer, cfg, box, k, assets.locks, false);
    placeBosses(layer, cfg, box, k, bosses, false);
    placeSpots(layer, cfg, box, k, spots, false, nearQ);
    const me = document.createElement("div");
    me.className = "me";
    me.innerHTML = ME_SVG;
    me.style.left = `${V / 2}px`;
    me.style.top = `${V / 2}px`;
    me.style.transform = `rotate(${arrowDeg(cfg, fix!.yaw)}deg)`;
    view.appendChild(me);
    if (near) $("mini-right").innerHTML = `<span class="g">${esc(near.name)}</span> <span class="num">~${Math.round(near.dist)} m</span>`;
    $("mini-quest").innerHTML = nearQ ? `<span class="t">◆ ${esc(nearQ.quest)}</span> <span class="num">~${Math.round(nearQ.dist)} m</span>` : "";
    return;
  }

  // Full map: the whole SVG fitted to the panel width, times the zoom.
  const W = view.clientWidth || 420;
  const H = (box.h * W) / box.w;
  const k = (W / box.w) * fullZoom;
  view.style.height = `${H}px`;
  const layer = mapLayer(view, assets, box.w * k, box.h * k);
  const c = fullCenter ?? (hasFix && fullZoom > 1 ? project(cfg, fix!.x, fix!.z) : [box.minX + box.w / 2, box.minY + box.h / 2]);
  const [tx, ty] = panOffset(W, H, box.w * k, box.h * k, (c[0] - box.minX) * k, (c[1] - box.minY) * k);
  layer.style.transform = `translate(${tx}px, ${ty}px)`;
  fullView = { tx, ty, k0: W / box.w, zoom: fullZoom, W, H, minX: box.minX, minY: box.minY, lw: box.w * k, lh: box.h * k };
  for (const e of assets.extracts) {
    if (e.faction === "scav") continue;
    const [ex, ey] = project(cfg, e.x, e.z);
    const dot = document.createElement("div");
    dot.className = "exfil" + (near && e.name === near.name ? " near" : "");
    dot.style.left = `${(ex - box.minX) * k}px`;
    dot.style.top = `${(ey - box.minY) * k}px`;
    dot.innerHTML = `<span>${esc(e.name)}</span>`;
    layer.appendChild(dot);
  }
  placeTrail(layer, cfg, box, k, key, box.w * k, box.h * k);
  placeZones("sniper", layer, cfg, box, k, assets.snipers, box.w * k, box.h * k);
  placeZones("mine", layer, cfg, box, k, assets.mines, box.w * k, box.h * k);
  placeLoot(layer, cfg, box, k, assets.loot);
  placeLocks(layer, cfg, box, k, assets.locks, true);
  placeBosses(layer, cfg, box, k, bosses, true);
  placeSpots(layer, cfg, box, k, spots, true, nearQ);
  if (hasFix) {
    const [px, py] = project(cfg, fix!.x, fix!.z);
    const me = document.createElement("div");
    me.className = "me";
    me.innerHTML = ME_SVG;
    me.style.left = `${(px - box.minX) * k}px`;
    me.style.top = `${(py - box.minY) * k}px`;
    me.style.transform = `rotate(${arrowDeg(cfg, fix!.yaw)}deg)`;
    layer.appendChild(me);
  }
  if (near) $("full-ext").innerHTML = `Nearest <span class="g">${esc(near.name)}</span> <span class="num">~${Math.round(near.dist)} m</span>`;
  $("full-quest").innerHTML = nearQ
    ? `<span class="t">◆ ${esc(nearQ.quest)}</span> <span class="num">~${Math.round(nearQ.dist)} m</span> · ${esc(nearQ.step)}`
    : spots.length
      ? `<span class="t">◆</span> ${spots.length} tracked quest spot${spots.length > 1 ? "s" : ""} on this map`
      : "";
  $("full-quest").hidden = !$("full-quest").innerHTML;
  const bs = currentSettings?.minimap.bossMarkers === false ? "" : bossSummary(assets);
  $("full-bosses").innerHTML = bs ? `<span class="bz">☠ Bosses</span> ${bs}` : "";
  $("full-bosses").hidden = !bs;
}

// ---- Full map zoom: the zoom hotkey (centred on you), or the mouse wheel / drag when a cursor is up.
const ZOOM_STEPS = [1, 2, 4];

window.overlay.onMapZoom(() => {
  fullZoom = ZOOM_STEPS[(ZOOM_STEPS.findIndex((z) => z >= fullZoom - 0.01) + 1) % ZOOM_STEPS.length];
  fullCenter = null;
  renderMap();
});

// Drawing the full map rebuilds every marker, so wheel zooms are drawn at most once per frame and a
// drag only slides the map layer that's already there.
let renderQueued = false;
function renderMapSoon() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderMap();
  });
}

{
  const view = $("full-view");
  let drag: { x: number; y: number; c: [number, number] } | null = null;
  const centerNow = (): [number, number] | null => {
    if (!fullView) return null;
    const k = fullView.k0 * fullView.zoom;
    return [fullView.minX + (fullView.W / 2 - fullView.tx) / k, fullView.minY + (fullView.H / 2 - fullView.ty) / k];
  };
  view.addEventListener("mouseenter", () => window.overlay.mapHover(true));
  view.addEventListener("mouseleave", () => {
    drag = null;
    window.overlay.mapHover(false);
  });
  view.addEventListener("wheel", (e) => {
    if (!fullView) return;
    e.preventDefault();
    const r = view.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const next = zoomAround(fullView, mx, my, e.deltaY < 0);
    fullZoom = next.zoom;
    fullCenter = next.center;
    // Keep the geometry current so several wheel steps within one frame add up correctly.
    const k = fullView.k0 * fullZoom;
    const lw = (fullView.lw / fullView.zoom) * fullZoom;
    const lh = (fullView.lh / fullView.zoom) * fullZoom;
    [fullView.tx, fullView.ty] = panOffset(fullView.W, fullView.H, lw, lh, (next.center[0] - fullView.minX) * k, (next.center[1] - fullView.minY) * k);
    Object.assign(fullView, { zoom: fullZoom, lw, lh });
    renderMapSoon();
  }, { passive: false });
  view.addEventListener("mousedown", (e) => {
    const c = centerNow();
    if (c && e.button === 0) drag = { x: e.clientX, y: e.clientY, c };
  });
  window.addEventListener("mouseup", () => (drag = null));
  view.addEventListener("mousemove", (e) => {
    if (!drag || !fullView || !(e.buttons & 1)) return;
    const k = fullView.k0 * fullView.zoom;
    fullCenter = [drag.c[0] - (e.clientX - drag.x) / k, drag.c[1] - (e.clientY - drag.y) / k];
    const layer = svgFor.get(view)?.layer;
    if (!layer || renderQueued) return renderMapSoon();
    [fullView.tx, fullView.ty] = panOffset(fullView.W, fullView.H, fullView.lw, fullView.lh, (fullCenter[0] - fullView.minX) * k, (fullCenter[1] - fullView.minY) * k);
    layer.style.transform = `translate(${fullView.tx}px, ${fullView.ty}px)`;
  });
  view.addEventListener("dblclick", () => {
    fullZoom = 1;
    fullCenter = null;
    renderMap();
  });
}

window.overlay.getPlayerFix().then((f) => {
  if (f) fix = f;
  renderMap();
});
window.overlay.onPlayerFix((f) => {
  fix = f;
  addToTrail(f);
  renderMap();
});
window.overlay.onMinimapMode((m) => {
  if (m !== "full") window.overlay.mapHover(false);
  mapMode = m;
  renderMap();
});
setInterval(() => {
  if (mapMode === "off" || !fix) return;
  $(mapMode === "mini" ? "mini-age" : "full-age").textContent = (mapMode === "full" && fullZoom > 1 ? `${fullZoom.toFixed(fullZoom % 1 ? 1 : 0)}× · ` : "") + ageText();
}, 1000);

// ---- Between-raid panels (F8) -----------------------------------------------------------------
let betweenOpen = false;
let betweenSeq = 0;

const kRub = (n: number) => (Math.abs(n) >= 1e6 ? `₽ ${(n / 1e6).toFixed(2)}M` : rub(n));

async function refreshBetween() {
  if (!betweenOpen) return;
  const seq = ++betweenSeq;
  const [d] = await Promise.all([window.overlay.getBetween(), loadQuests()]);
  if (seq !== betweenSeq || !d) return;

  const q = d.quests;
  const tracked = trackedQuests();
  $("bw-qcount").textContent = `${tracked.length} tracked · ${q.active.length} active`;
  const trackedHtml = tracked.length
    ? tracked.slice(0, 4).map((t) => questBlock(t, null, 5)).join("") +
      (tracked.length > 4 ? `<div class="sub">+${tracked.length - 4} more tracked</div>` : "") +
      (q.active.some((t) => !t.tracked)
        ? `<div class="row" style="margin-top:calc(var(--u)*8)"><span class="k">Also active</span><span class="sub"><span class="key">${esc(currentSettings?.hotkeys.quests ?? "F9")}</span> to track</span></div>`
        : "")
    : `<div class="sub" style="margin-bottom:calc(var(--u)*4)">Press <span class="key">${esc(currentSettings?.hotkeys.quests ?? "F9")}</span> to pick quests to track and see their steps here.</div>`;
  const list = trackedHtml + q.active
    .filter((t) => !t.tracked)
    .slice(0, tracked.length ? 5 : 8)
    .map((t) => `<div class="chk"><i></i><span>${esc(t.name)}<span class="sub">· ${esc(t.maps.join(", ") || t.trader)}</span></span></div>`)
    .join("");
  const untracked = q.active.filter((t) => !t.tracked).length;
  const shown = tracked.length ? 5 : 8;
  const more = untracked > shown ? `<div class="sub">+${untracked - shown} more</div>` : "";
  const unknown = q.unknown ? `<div class="sub">${q.unknown} more the logs mention but tarkov.dev couldn't name.</div>` : "";
  const keep = q.keep.length
    ? `<div class="row" style="margin-top:calc(var(--u)*8)"><span class="k">Keep (found in raid)</span><span class="t">${q.keep.reduce((n, k) => n + k.count, 0)} items</span></div>
       <div class="sub">${q.keep.slice(0, 6).map((k) => `${esc(k.name)} ×${k.count}`).join(" · ")}${q.keep.length > 6 ? " …" : ""}</div>`
    : "";
  const done = q.finishedToday ? `<div class="row"><span class="k">Completed today</span><span>${q.finishedToday}</span></div>` : "";
  const failed = d.failed.length
    ? `<div class="failed"><div class="row"><span class="bad">Failed · restart at the trader</span><span class="sub">${d.failed.length}</span></div>${d.failed
        .slice(0, 4)
        .map((f) => `<div class="sub">${esc(f.name)}${f.trader ? ` · ${esc(f.trader)}` : ""}</div>`)
        .join("")}</div>`
    : "";
  $("bw-quests").innerHTML =
    failed + (list || unknown || keep
      ? list + more + unknown + keep + done
      : `<div class="empty">No active quests seen yet. They appear as the game logs quest starts and hand-ins.</div>${done}`);

  // Squad (Settings → Squad)
  const sq = d.squad;
  $("bw-squad-panel").hidden = !sq;
  if (sq) {
    $("bw-scount").textContent = sq.members.length ? `${sq.members.length} squadmate${sq.members.length > 1 ? "s" : ""}` : "";
    const mates = sq.members
      .map((m) => {
        const items = m.needs.items.slice(0, 6).map((i) => `${esc(i.name)} ×${i.count}${i.fir ? " FIR" : ""}`).join(" · ");
        return `<div class="hrow"><div class="row"><span class="t">${esc(m.name)}</span><span class="sub">${m.needs.quests.length} quest${m.needs.quests.length === 1 ? "" : "s"}</span></div>
          <div class="items">${items || "Nothing needed right now"}${m.needs.items.length > 6 ? " …" : ""}</div></div>`;
      })
      .join("");
    $("bw-squad").innerHTML =
      (sq.error ? `<div class="sub bad">${esc(sq.error)}</div>` : "") +
      (mates || `<div class="empty">No squadmates yet. Give friends your code from Settings → Squad.</div>`);
  }

  // Traders restock and Goons sightings
  const until = (iso: string) => {
    const sec = (Date.parse(iso) - Date.now()) / 1000;
    return sec <= 0 ? "now" : sec >= 3600 ? `${Math.floor(sec / 3600)} h ${Math.floor((sec % 3600) / 60)} m` : `${Math.ceil(sec / 60)} m`;
  };
  const agoMin = (at: number) => {
    const m = Math.max(0, Math.round((Date.now() - at) / 60000));
    return m < 60 ? `${m} m ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
  };
  const tr = (currentSettings?.show.traders === false ? [] : d.traders)
    .slice(0, 8)
    .map((t) => `<div class="row"><span>${esc(t.name)}</span><span class="num">${until(t.resetAt)}</span></div>`)
    .join("");
  const gn = d.goons.length && currentSettings?.show.goons !== false
    ? `<div class="row total"><span class="k">Goons seen</span><span>${esc(d.goons[0].mapName)} <span class="sub">${agoMin(d.goons[0].at)}</span></span></div>${
        d.goons.length > 1 ? `<div class="sub">${d.goons.slice(1, 4).map((g) => `${esc(g.mapName)} ${agoMin(g.at)}`).join(" · ")}</div>` : ""
      }`
    : "";
  $("bw-traders-panel").hidden = !tr && !gn;
  $("bw-traders-title").textContent = tr ? "Trader restocks" : "Goons";
  $("bw-traders").innerHTML = tr + gn;

  $("bw-cmode").textContent = `${d.mode === "pve" ? "PVE" : "PVP"} prices · profit / hour`;
  $("bw-crafts").innerHTML = d.crafts.length
    ? d.crafts
        .map((c) => `<div class="row"><span>${esc(c.name)}<span class="sub">· ${esc(c.station)} · ${c.hours} h</span></span><span class="num g">${kRub(c.perHour)}</span></div>`)
        .join("")
    : `<div class="empty">${d.error ? "Couldn't load crafts from tarkov.dev." : "No profitable crafts right now."}</div>`;

  $("bw-cnote").textContent = d.craftsFiltered ? "Before flea fees · your station levels" : "Before flea fees · all station levels (set yours in Settings)";

  const h = d.hideout;
  const hList = h.next
    .slice(0, 5)
    .map(
      (n) => `<div class="hrow"><div class="row"><span>${esc(n.station)} <span class="t">${n.level}</span></span><span class="sub">${n.hours ? `${n.hours} h` : ""}</span></div>
        <div class="items">${[...n.money.map(esc), ...n.items.map((i) => `${esc(i.name)} ×${i.count}`)].join(" · ") || "No items needed"}${
          [...n.traders, ...n.skills].length ? ` <span class="sub">· ${esc([...n.traders, ...n.skills].join(", "))}</span>` : ""
        }</div></div>`,
    )
    .join("");
  const hMore = h.next.length > 5 ? `<div class="sub">+${h.next.length - 5} more ready to build</div>` : "";
  const hBlocked = h.blocked.length
    ? `<div class="sub" style="margin-top:calc(var(--u)*4)">Waiting on another station: ${esc(h.blocked.slice(0, 3).map((b) => `${b.station} ${b.level} (needs ${b.needs.join(", ")})`).join(" · "))}${h.blocked.length > 3 ? " …" : ""}</div>`
    : "";
  const hItems = h.items.length
    ? `<div class="row total"><span class="k">Keep for hideout</span><span class="t">${h.items.reduce((n, i) => n + i.count, 0)} items</span></div>
       <div class="sub">${h.items.slice(0, 8).map((i) => `${esc(i.name)} ×${i.count}`).join(" · ")}${h.items.length > 8 ? " …" : ""}</div>`
    : "";
  $("bw-hcount").textContent = h.set ? `${h.next.length} ready · ${h.maxed} maxed` : "next upgrades";
  $("bw-hideout").innerHTML = !h.set
    ? `<div class="empty">Set your station levels in Settings → Hideout (tray icon) to see what to build next.</div>`
    : hList
      ? hList + hMore + hBlocked + hItems
      : h.blocked.length
        ? hBlocked
        : `<div class="empty">${d.error ? "Couldn't load the hideout from tarkov.dev." : "Everything's built. Nice."}</div>`;

  const s = d.sales;
  const sales = s.today
    .slice(0, 8)
    .map((x) => `<div class="row"><span>${esc(x.name)}${x.count > 1 ? ` ×${x.count}` : ""}</span><span class="num g">${rub(x.roubles)}</span></div>`)
    .join("");
  const expired = s.expiredToday
    .slice(0, 4)
    .map((x) => `<div class="row"><span>${esc(x.name)}${x.count > 1 ? ` ×${x.count}` : ""}</span><span class="k">expired</span></div>`)
    .join("");
  $("bw-sales").innerHTML =
    sales || expired
      ? `${sales}${expired}<div class="row total"><span class="k">Total</span><span class="num big">${rub(s.total)}</span></div>`
      : `<div class="empty">No flea sales today yet.</div>`;

  const last = d.lastRaid;
  $("bw-last-panel").hidden = !last;
  if (last) {
    const t = (n: number | null) => (n == null ? "—" : mmss(n));
    $("bw-lastmap").textContent = last.mapName;
    $("bw-last").innerHTML = `<div class="row"><span class="k">Queue · load · raid</span><span class="num">${t(last.queueSeconds)} · ${t(last.loadSeconds)} · ${t(last.raidSeconds)}</span></div>
      <div class="row"><span class="k">Quests completed today</span><span>${q.finishedToday}</span></div>`;
  }
  const patchNote = d.patch && currentSettings?.show.patchNotice !== false
    ? `${d.patch.title}, ${agoMin(d.patch.at)}: quest and price data may be a bit off for a day or two. Spot something wrong? Send feedback.`
    : "";
  $("bw-error").textContent = [d.error ? `tarkov.dev: ${d.error} (showing saved data)` : "", patchNote].filter(Boolean).join(" · ");
}

window.overlay.onBetweenVisible((v) => {
  betweenOpen = v;
  $("between").hidden = !v;
  renderTracker();
  void refreshBetween();
});
window.overlay.onBetweenChanged(() => void refreshBetween());

// ---- Settings (applied live when changed in the Settings window) ------------------------------
function applySettings(s: Settings) {
  const root = document.documentElement.style;
  root.setProperty("--pa", String(s.panelOpacity));
  root.setProperty("--scale", String(s.uiScale));
  root.setProperty("--mini", String(s.minimap.size));
  root.setProperty("--full", String(s.minimap.fullSize));
  root.setProperty("--quest", s.minimap.questColor);
  if (!raid || raid.sessionMode === "unknown") $("mode").textContent = s.gameMode === "pve" ? "PVE" : "PVP";
  sourceEl.textContent = `${s.gameMode === "pve" ? "PVE" : "PVP"} prices from tarkov.dev`;
  $("hk-toggle").textContent = s.hotkeys.togglePanels;
  $("hk-price").textContent = s.hotkeys.priceCheck;
  $("hk-map").textContent = s.hotkeys.minimap;
  $("hk-map2").textContent = s.hotkeys.minimap;
  $("hk-between").textContent = s.hotkeys.between;
  $("hk-quests").textContent = s.hotkeys.quests;
  $("hk-quests2").textContent = s.hotkeys.quests;
  $("hk-settings").textContent = s.hotkeys.settings;
  $("hk-ammo").textContent = s.hotkeys.ammo;
  $("clock").hidden = !s.show.clock;
  if (!s.show.banner) $("banner").hidden = true;
  $("mini").classList.toggle("square", s.minimap.shape === "square");
  currentSettings = s;
  renderTracker();
  renderScav();
  void refreshBetween();
  // Sizes changed: rebuild the map at the new size.
  svgFor.clear();
  renderMap();
}

window.overlay.getSettings().then(applySettings);
window.overlay.onSettings(applySettings);

// ---- Quests: tracked-quests panel and quest picker (F9) ---------------------------------------
let questsData: QuestsData | null = null;
let questsSeq = 0;
let pickerOpen = false;
let pickSel = 0;
let pickList: QuestInfo[] = [];

async function loadQuests() {
  const seq = ++questsSeq;
  const d = await window.overlay.getQuests();
  if (seq === questsSeq && d) questsData = d;
}

const trackedQuests = () => (questsData?.quests ?? []).filter((q) => q.tracked);

/** The map the tracker focuses on: the one loading or being played, else none. */
function focusMap(): { key: string; name: string } | null {
  if (!raid || !raid.mapKey) return null;
  return ["loading", "matching", "starting", "in-raid"].includes(raid.phase) ? { key: raid.mapKey, name: raid.mapName ?? raid.mapKey } : null;
}

const onMap = (keys: string[], map: string) => keys.length === 0 || keys.includes(map);

function keysLine(keys: string[][]): string {
  return keys.length ? `<div class="keys"><span class="tag">Key</span> ${keys.map((alts) => alts.map(esc).join(" or ")).join(" + ")}</div>` : "";
}

function stepHtml(st: QuestStep, map: string | null, clickable = false): string {
  const away = map && !onMap(st.mapKeys, map);
  const where = st.mapNames.length && (!map || away) ? `<span class="tag">${esc(st.mapNames.join(" / "))}</span>` : "";
  const fir = st.fir ? `<span class="tag">FIR</span>` : "";
  const opt = st.optional ? ` <span class="sub">(optional)</span>` : "";
  const attr = clickable ? ` data-step="${esc(st.id)}" role="checkbox" aria-checked="${st.done}"` : "";
  return `<div class="step${st.done ? " done" : ""}${away ? " away" : ""}"${attr}><i></i><span>${esc(st.text)}${opt}${fir}${where}</span></div>${st.done ? "" : keysLine(st.keys)}`;
}

/** One tracked quest with its open steps. With a map, steps elsewhere fold into "+N elsewhere". */
function questBlock(q: QuestInfo, map: string | null, maxSteps = 8): string {
  const open = q.steps.filter((s) => !s.done);
  const here = map ? open.filter((s) => onMap(s.mapKeys, map)) : open;
  const elsewhere = open.length - here.length;
  const doneN = q.steps.length - open.length;
  const steps = here.slice(0, maxSteps).map((s) => stepHtml(s, map)).join("");
  const extra = here.length > maxSteps ? here.length - maxSteps : 0;
  const notes = [
    extra ? `+${extra} more step${extra > 1 ? "s" : ""}` : "",
    elsewhere ? `+${elsewhere} on other maps` : "",
    !open.length ? "All steps ticked off · hand it in" : "",
  ].filter(Boolean);
  return `<div class="tq"><div class="tq-name"><span>${esc(q.name)}</span><span class="sub">${esc(q.trader)}${doneN ? ` · ${doneN}/${q.steps.length}` : ""}</span></div>
    ${steps}${notes.length ? `<div class="more">${notes.join(" · ")}</div>` : ""}</div>`;
}

function renderTracker() {
  const el = $("tracker");
  const tracked = trackedQuests();
  const blocked = pickerOpen || !$("ammo").hidden || !pricePanel.hidden || betweenOpen || currentSettings?.show.tracker === false;
  if (blocked || !tracked.length) {
    el.hidden = true;
    return;
  }
  const fm = focusMap();
  const filter = !!fm && currentSettings?.tracker.onlyThisMap !== false;
  const shown = filter ? tracked.filter((q) => q.mapKeys.length === 0 || q.mapKeys.includes(fm!.key) || q.steps.some((s) => !s.done && onMap(s.mapKeys, fm!.key))) : tracked;
  $("tr-map").textContent = fm ? fm.name : `${tracked.length} tracked`;
  $("tr-body").innerHTML = shown.length
    ? shown.map((q) => questBlock(q, fm?.key ?? null)).join("")
    : `<div class="empty sub">None of your tracked quests have steps on ${esc(fm?.name ?? "this map")}.</div>`;
  const hiddenN = tracked.length - shown.length;
  $("tr-note").textContent = hiddenN ? `${hiddenN} tracked for other maps` : questsData?.error ? "Offline · saved quest data" : "";
  el.hidden = false;
}

// -- picker
const qq = $<HTMLInputElement>("qq");

function matches(q: QuestInfo, words: string[]): boolean {
  const hay = `${q.name} ${q.trader} ${q.maps.join(" ")}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

function statusTag(q: QuestInfo): string {
  if (q.status === "started") return `<span class="tag">Active</span>`;
  if (q.status === "finished") return `<span class="tag" style="color:var(--green)">Done</span>`;
  if (q.status === "failed") return `<span class="tag" style="color:var(--red)">Failed</span>`;
  return q.minLevel ? `<span class="sub">Lvl ${q.minLevel}</span>` : "";
}

function renderPicker(keepSel = true) {
  if (!pickerOpen) return;
  const all = questsData?.quests ?? [];
  const words = qq.value.toLowerCase().split(/\s+/).filter(Boolean);
  const prevId = keepSel ? pickList[pickSel]?.id : undefined;
  pickList = words.length
    ? all.filter((q) => matches(q, words)).slice(0, 80)
    : all.filter((q) => q.favorite || q.tracked || q.status === "started");
  const browse = !words.length && !pickList.length;
  if (browse) pickList = all.filter((q) => q.status === null).slice(0, 80);
  const i = prevId ? pickList.findIndex((q) => q.id === prevId) : -1;
  pickSel = i >= 0 ? i : Math.min(pickSel, Math.max(0, pickList.length - 1));
  if (!keepSel) pickSel = 0;

  $("qp-list").innerHTML = pickList.length
    ? pickList
        .map(
          (q, n) => `<button class="qi${n === pickSel ? " sel" : ""}${q.favorite ? " fav" : ""}${q.tracked ? " on" : ""}" data-n="${n}" role="option" aria-selected="${n === pickSel}">
            <span class="star" data-star="${n}" title="${q.favorite ? "Unfavorite" : "Favorite (stays at the top)"}">${q.favorite ? "★" : "☆"}</span>
            <span>${esc(q.name)}<span class="sub">${esc([q.trader, q.maps.join(", ")].filter(Boolean).join(" · "))}</span></span><span class="qi-tags">${q.tracked ? `<span class="tag trk" title="Shown in the tracker">Tracked</span>` : ""}${statusTag(q)}</span></button>`,
        )
        .join("")
    : `<div class="msg">${
        !questsData
          ? "Loading quests…"
          : questsData.error && !all.length
            ? `Couldn't load quests from tarkov.dev: ${esc(questsData.error)}`
            : words.length
              ? `No quests match “${esc(qq.value)}”.`
              : "No quests yet."
      }</div>`;
  const tracked = all.filter((q) => q.tracked).length;
  const favs = all.filter((q) => q.favorite).length;
  const counts = `${favs ? `${favs} ★ · ` : ""}${tracked} tracked`;
  $("qp-count").textContent = words.length
    ? `${pickList.length} found · ${counts}`
    : browse
      ? `No active quests from the logs yet · type to search all ${all.length}`
      : `${counts} · active from game logs · type to search all ${all.length}`;
  $("qp-list").querySelector(".sel")?.scrollIntoView({ block: "nearest" });
  renderDetail();
}

function renderDetail() {
  const q = pickList[pickSel];
  const el = $("qp-detail");
  if (!q) {
    el.innerHTML = `<div class="msg">Search for a quest by name, trader or map. Press Enter to track it, or click ☆ to keep it at the top without tracking.</div>`;
    return;
  }
  const facts = [q.trader, q.minLevel ? `level ${q.minLevel}` : "", q.kappa ? "needed for Kappa" : "", q.maps.join(", ")].filter(Boolean);
  const done = q.steps.filter((s) => s.done).length;
  el.innerHTML = `<h3>${esc(q.name)}</h3><div class="sub">${esc(facts.join(" · "))}</div>
    <div class="qp-actions"><button class="btn${q.tracked ? " off" : ""}" data-track="1" title="Show in the tracker panel">${q.tracked ? "Untrack" : "Track"}</button>
      <button class="btn${q.favorite ? " off" : ""}" data-fav="1" title="Keep at the top of this list">${q.favorite ? "★ Unfavorite" : "☆ Favorite"}</button>
      ${statusTag(q)}${done ? `<span class="sub">${done}/${q.steps.length} ticked</span>` : ""}
      ${q.wiki ? `<a href="${esc(q.wiki)}" target="_blank" rel="noreferrer">Wiki</a>` : ""}</div>
    ${q.steps.map((s) => stepHtml(s, null, true)).join("")}`;
}

async function toggleFavorite(q: QuestInfo) {
  q.favorite = !q.favorite;
  renderPicker();
  await window.overlay.setFavorite(q.id, q.favorite);
}

async function toggleTrack(q: QuestInfo) {
  q.tracked = !q.tracked; // show it at once; the main process confirms with quests:changed
  renderPicker();
  renderTracker();
  await window.overlay.setTracked(q.id, q.tracked);
}

$("qp-list").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const star = t.closest<HTMLElement>("[data-star]");
  const b = t.closest<HTMLElement>(".qi");
  if (!b) return;
  pickSel = Number(b.dataset.n);
  if (star) void toggleFavorite(pickList[pickSel]);
  else renderPicker();
  qq.focus();
});

$("qp-detail").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const q = pickList[pickSel];
  if (!q) return;
  if (t.closest("[data-track]")) {
    void toggleTrack(q);
    qq.focus();
    return;
  }
  if (t.closest("[data-fav]")) {
    void toggleFavorite(q);
    qq.focus();
    return;
  }
  const stepEl = t.closest<HTMLElement>("[data-step]");
  if (!stepEl) return;
  const st = q.steps.find((s) => s.id === stepEl.dataset.step);
  if (!st) return;
  st.done = !st.done;
  renderDetail();
  renderTracker();
  void window.overlay.setStepDone(st.id, st.done);
  qq.focus();
});

qq.addEventListener("input", () => renderPicker(false));
qq.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!pickList.length) return;
    pickSel = (pickSel + (e.key === "ArrowDown" ? 1 : -1) + pickList.length) % pickList.length;
    renderPicker();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const q = pickList[pickSel];
    if (q) void toggleTrack(q);
  }
});

window.overlay.onQuestPicker(async (open) => {
  pickerOpen = open;
  $("qpick").hidden = !open;
  renderTracker();
  if (!open) return;
  qq.focus();
  qq.select();
  renderPicker();
  await loadQuests();
  renderPicker();
});

window.overlay.onQuestsChanged(async () => {
  await loadQuests();
  renderTracker();
  renderPicker();
  renderMap();
});

void loadQuests().then(() => {
  renderTracker();
  renderMap();
});

$("qp-settings").addEventListener("click", () => window.overlay.openSettings());

// ---- Ammo chart (F11) --------------------------------------------------------------------------
let ammoData: AmmoChart | null = null;
let ammoCal: string | null = null;
let ammoSort: { key: keyof AmmoRow | "total"; dir: 1 | -1 } = { key: "pen", dir: -1 };
const aq = $<HTMLInputElement>("aq");

/** 0–6: how well a round goes through armor of this class (pen vs. class × 10). */
function armorScore(pen: number, cls: number): number {
  const d = pen - cls * 10;
  return d >= 10 ? 6 : d >= 5 ? 5 : d >= 0 ? 4 : d >= -5 ? 3 : d >= -10 ? 2 : d >= -15 ? 1 : 0;
}

const AMMO_COLS: { key: keyof AmmoRow | "total"; label: string; title?: string }[] = [
  { key: "name", label: "Round" },
  { key: "total", label: "Dmg", title: "Damage (pellets × damage for shot)" },
  { key: "pen", label: "Pen", title: "Penetration" },
  { key: "armorDamage", label: "Armor dmg", title: "Armor damage %" },
  { key: "frag", label: "Frag", title: "Fragmentation chance" },
  { key: "speed", label: "m/s", title: "Muzzle velocity" },
  { key: "price", label: "Price", title: "Cheapest buy price" },
];

function renderAmmo() {
  if ($("ammo").hidden) return;
  const all = ammoData?.rounds ?? [];
  const words = aq.value.toLowerCase().split(/\s+/).filter(Boolean);
  const cals = [...new Set(all.map((r) => r.caliber))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (!ammoCal || !cals.includes(ammoCal)) ammoCal = cals.includes("5.56x45") ? "5.56x45" : cals[0] ?? null;
  const hit = (r: AmmoRow) => words.every((w) => `${r.name} ${r.fullName} ${r.caliber}`.toLowerCase().includes(w));
  const rows = (words.length ? all.filter(hit) : all.filter((r) => r.caliber === ammoCal)).slice();
  const val = (r: AmmoRow) => (ammoSort.key === "total" ? r.damage * r.pellets : (r[ammoSort.key] as number | string | null));
  rows.sort((a, b) => {
    const x = val(a), y = val(b);
    if (x == null) return 1;
    if (y == null) return -1;
    return (typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number)) * ammoSort.dir;
  });
  const counts = new Map<string, number>();
  for (const r of words.length ? all.filter(hit) : all) counts.set(r.caliber, (counts.get(r.caliber) ?? 0) + 1);
  $("am-cals").innerHTML = cals
    .filter((c) => !words.length || counts.has(c))
    .map((c) => `<button class="am-cal${!words.length && c === ammoCal ? " sel" : ""}" data-cal="${esc(c)}">${esc(c)}<span class="sub">${counts.get(c) ?? 0}</span></button>`)
    .join("");
  $("am-head").innerHTML =
    AMMO_COLS.map((c) => `<th data-sort="${c.key}"${c.title ? ` title="${esc(c.title)}"` : ""}${ammoSort.key === c.key ? ` class="on"` : ""}>${esc(c.label)}${ammoSort.key === c.key ? (ammoSort.dir < 0 ? " ▾" : " ▴") : ""}</th>`).join("") +
    [1, 2, 3, 4, 5, 6].map((c) => `<th class="ac" title="Armor class ${c}">${c}</th>`).join("");
  $("am-rows").innerHTML = rows.length
    ? rows
        .map(
          (r) => `<tr><td><span class="name">${esc(r.name)}</span>${r.tracer ? ` <span class="sub">tracer</span>` : ""}${words.length ? ` <span class="sub">${esc(r.caliber)}</span>` : ""}</td>
            <td class="num">${r.pellets > 1 ? `${r.pellets}×${r.damage}` : r.damage}</td><td class="num">${r.pen}</td><td class="num">${r.armorDamage}</td>
            <td class="num">${r.frag}%</td><td class="num">${r.speed ?? "—"}</td><td class="num">${r.price ? rub(r.price) : "—"}</td>
            ${[1, 2, 3, 4, 5, 6].map((c) => { const s = armorScore(r.pen, c); return `<td class="ac s${s}">${s}</td>`; }).join("")}</tr>`,
        )
        .join("")
    : `<tr><td colspan="13" class="msg">${!ammoData ? "Loading ammo…" : ammoData.error && !all.length ? `Couldn't load ammo: ${esc(ammoData.error)}` : "No rounds match."}</td></tr>`;
  $("am-mode").textContent = ammoData ? (ammoData.mode === "pve" ? "PVE prices" : "PVP prices") : "";
  $("am-count").textContent = words.length ? `${rows.length} rounds` : `${rows.length} rounds · ${cals.length} calibers`;
}

$("am-cals").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cal]");
  if (!b) return;
  ammoCal = b.dataset.cal ?? null;
  aq.value = "";
  renderAmmo();
  aq.focus();
});
$("am-head").addEventListener("click", (e) => {
  const th = (e.target as HTMLElement).closest<HTMLElement>("[data-sort]");
  if (!th) return;
  const key = th.dataset.sort as typeof ammoSort.key;
  ammoSort = ammoSort.key === key ? { key, dir: (ammoSort.dir * -1) as 1 | -1 } : { key, dir: key === "name" || key === "price" ? 1 : -1 };
  renderAmmo();
  aq.focus();
});
aq.addEventListener("input", renderAmmo);
aq.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const cals = [...new Set((ammoData?.rounds ?? []).map((r) => r.caliber))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const i = ammoCal ? cals.indexOf(ammoCal) : -1;
  ammoCal = cals[(i + (e.key === "ArrowDown" ? 1 : -1) + cals.length) % cals.length] ?? null;
  aq.value = "";
  renderAmmo();
  $("am-cals").querySelector(".sel")?.scrollIntoView({ block: "nearest" });
});

window.overlay.onAmmoChart(async (open) => {
  $("ammo").hidden = !open;
  renderTracker();
  if (!open) return;
  aq.focus();
  aq.select();
  renderAmmo();
  ammoData = await window.overlay.getAmmoChart();
  renderAmmo();
});
