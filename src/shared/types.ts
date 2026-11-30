// Types shared by the main process, preload and renderer.
// Keep this file free of runtime code: the renderer only uses it for types.

export type GameMode = "pve" | "regular";

export interface Hotkeys {
  /** Show or hide every overlay panel. */
  togglePanels: string;
  /** Open the price check search box (makes the overlay take input until Esc). */
  priceCheck: string;
  /** Cycle the map: off → mini map → full map → off. */
  minimap: string;
  /** Show / hide the between-raid panels (quests, crafts, flea sales, last raid). */
  between: string;
  /** Open the quest picker: search quests, track them and tick off steps (takes input until Esc). */
  quests: string;
  settings: string;
  /** Open the ammo chart (takes input until Esc). */
  ammo: string;
  /** Zoom the full map in on you: 1× → 2× → 4× → 1× (opens the full map if it's closed). */
  mapZoom: string;
}

export type MinimapMode = "off" | "mini" | "full";

export interface Settings {
  gameMode: GameMode;
  /** Panel background opacity, 0.4 to 1. */
  panelOpacity: number;
  /** Size of all panels and text, 0.7 to 1.5 (1 = as designed at 1600 px wide). */
  uiScale: number;
  /** Optional parts of the overlay. */
  show: {
    /** The two in-game Tarkov clock times on the strip. */
    clock: boolean;
    /** "Detected · map · PVE" banner when a map loads. */
    banner: boolean;
    /** Open the between-raid panels by themselves when a raid ends. */
    betweenAuto: boolean;
    /** The tracked-quests panel (top left). */
    tracker: boolean;
    /** Trader restock times in the between-raid panels. */
    traders: boolean;
    /** Recent Goons sightings in the between-raid panels. */
    goons: boolean;
    /** The flea fee row in the price check. */
    fleaFee: boolean;
    /** The scav cooldown countdown on the status strip. */
    scavTimer: boolean;
    /** "The game was just patched" note in the between-raid panels for 2 days after a patch. */
    patchNotice: boolean;
  };
  tracker: {
    /** In raid, only show tracked quests with steps on the map you're on. */
    onlyThisMap: boolean;
    /** Track a quest by itself when the logs say you've started it. */
    autoTrack: boolean;
  };
  hotkeys: Hotkeys;
  /** Start the overlay when you sign in to Windows (installed or portable .exe only). */
  startWithWindows: boolean;
  /** Index into screen.getAllDisplays(); 0 is used if the display is missing. */
  display: number;
  /**
   * Your EFT install folder or its Logs folder. Leave null to find it automatically
   * (launcher registry entry, Steam, then C:\Battlestate Games\EFT).
   */
  eftLogsPath: string | null;
  minimap: {
    /** "circle" (default) or "square" (shows a bit more). */
    shape: "circle" | "square";
    /** How many metres from you to the edge of the mini map. */
    radiusMeters: number;
    /** Mini map width in design pixels (scaled with uiScale), 120 to 320. */
    size: number;
    /** Full map width in design pixels, 300 to 700. */
    fullSize: number;
    /** Whether the map is showing when the overlay starts. */
    startMode: "off" | "mini";
    /** Tap the map key for the mini map, hold it to peek at the full map (Windows). */
    holdToPeek: boolean;
    /** Show where tracked quest steps happen on the mini and full map. */
    questMarkers: boolean;
    bossMarkers: boolean;
    mineMarkers: boolean;
    sniperMarkers: boolean;
    /** Colour of tracked quest spots and their names on the mini and full map, as #rrggbb. */
    questColor: string;
    /** Locked doors with the key that opens them (keys for tracked quests stand out). */
    keyMarkers: boolean;
    /** A faint line through the spots you took screenshots at this raid. */
    trail: boolean;
    /** Loot containers to show, by kind. */
    loot: { safe: boolean; pc: boolean; stash: boolean; med: boolean; weapon: boolean };
  };
  /** Sounds and reminders. */
  alerts: {
    /** Chime when a raid is found (matching done). */
    matchFound: boolean;
    /** Chime when the raid countdown starts. */
    raidStarting: boolean;
    /** Chime when your scav is ready again. */
    scavReady: boolean;
    /** A reminder on screen when a quest fails, so you restart it. */
    failedQuest: boolean;
    /** 0 to 1. */
    volume: number;
    /** Your scav cooldown in minutes; 0 = the game's base cooldown. */
    scavCooldownMin: number;
  };
  /** Friends in the same squad see each other's needed quest and hideout items. */
  squad: {
    /** Shown to your squad. */
    name: string;
    /** "ABCD-EFGH-JKLM", or null when you're not in a squad. */
    code: string | null;
  };
  /** Your quest progress backed up to the overlay's server, so it follows you to a new PC. */
  backup: {
    enabled: boolean;
    /** Your private backup code ("ABCD-EFGH-JKLM"); made on first start. Enter it on a new PC to bring your progress. */
    code: string | null;
  };
  screenshots: {
    /** Leave null for Documents\Escape From Tarkov\Screenshots. */
    folder: string | null;
    /** Move position screenshots to the Recycle Bin once read, so they don't pile up. */
    recycleAfterRead: boolean;
  };
}

/** Your position, read from the filename of the newest Tarkov screenshot. */
export interface PlayerFix {
  x: number;
  y: number;
  z: number;
  /** Facing in degrees, same convention as tarkov.dev. */
  yaw: number;
  /** When the screenshot appeared (ms since epoch). */
  at: number;
  /** tarkov.dev map key (e.g. "customs") from the logs at the time, or null if unknown. */
  mapKey: string | null;
}

/** Map placement data, from tarkov.dev's maps.json (interactive SVG maps only). */
export interface MapConfig {
  key: string;
  name: string;
  svgPath: string;
  svgLayer: string;
  /** [scaleX, marginX, scaleY, marginY]; scale is map units per in-game metre. */
  transform: [number, number, number, number];
  coordinateRotation: number;
  /** [[x, z], [x, z]] corners in game coordinates that the SVG is stretched over. */
  bounds: [[number, number], [number, number]];
}

export interface Extract {
  name: string;
  faction: string;
  x: number;
  z: number;
}

/** A place a boss can spawn; one entry per boss and zone. */
export interface BossSpawn {
  name: string;
  /** Chance the boss is on the map at all (0-1). */
  chance: number;
  /** Zone name, e.g. "Stronghold". */
  zone: string;
  x: number;
  z: number;
}

/** A minefield: its outline (game x, z corners) and middle. */
export interface MineField {
  x: number;
  z: number;
  outline: [number, number][];
}

/** A container worth checking: safe, PC, stash, medcase or weapon box. */
export interface LootSpot {
  kind: "safe" | "pc" | "stash" | "med" | "weapon";
  name: string;
  x: number;
  z: number;
}

/** A locked door or container and the key that opens it. */
export interface LockSpot {
  keyId: string;
  keyName: string;
  keyShort: string;
  /** door, container, trunk… */
  lockType: string;
  /** A marked-room key. */
  marked: boolean;
  x: number;
  z: number;
}

export interface MapAssets {
  config: MapConfig;
  /** SVG markup, or null if it couldn't be downloaded. */
  svg: string | null;
  extracts: Extract[];
  bosses: BossSpawn[];
  mines: MineField[];
  /** Areas scav snipers cover (same shape as minefields). */
  snipers: MineField[];
  loot: LootSpot[];
  locks: LockSpot[];
}

/** "regular" is PVP. */
export type SessionMode = "pve" | "regular" | "unknown";

/** idle → loading (map loading) → matching → starting (countdown) → in-raid → ended */
export type RaidPhase = "idle" | "loading" | "matching" | "starting" | "in-raid" | "ended";

export interface RaidState {
  logsPath: string | null;
  logsFound: boolean;
  /** From "Session mode:" in the logs; the price check follows it when known. */
  sessionMode: SessionMode;
  phase: RaidPhase;
  mapId: string | null;
  mapName: string | null;
  /** tarkov.dev map key, e.g. "customs". */
  mapKey: string | null;
  queueSeconds: number | null;
  loadSeconds: number | null;
  raidId: string | null;
  /** When the raid began (ms since epoch), from GameStarted. */
  startedAt: number | null;
  endedAt: number | null;
  /** PMC or scav raid, from the profile the raid was created for (null if unknown). */
  raidType: "pmc" | "scav" | null;
  /** Set when the logs look like a Tarkov patch changed them (raid detection may not work). */
  logWarning: string | null;
  updatedAt: number;
}

export interface PriceItem {
  id: string;
  name: string;
  shortName: string;
  width: number;
  height: number;
  iconLink: string | null;
  /** Flea 24h average, falling back to the last low price. Null if not sold on the flea. */
  fleaPrice: number | null;
  perSlot: number | null;
  bestTrader: { name: string; price: number } | null;
  /** Roubles the flea charges to list one at the 24h average (before Intel Center discounts), or null. */
  fleaFee?: number | null;
  /** Where the item sells for the most (after the flea fee when it's known). */
  bestPlace: "flea" | "trader" | null;
  /** How much more the best place pays than the other option. */
  bestPlaceMargin: number | null;
  questNames: string[];
  updated: string | null;
  /** Set for ammo. */
  ammo: AmmoStats | null;
  /** Trader barters that give this item ("get") or take it ("use"). */
  barters: BarterOffer[];
  /** Keep or sell, from your tracked quests, hideout levels and Kappa quests (null in demo mode). */
  keep?: KeepFlag | null;
}

export interface KeepFlag {
  /** keep: a tracked quest, the hideout or Kappa needs it · maybe: only other open quests · sell: nothing does. */
  verdict: "keep" | "maybe" | "sell";
  reasons: { kind: "tracked" | "hideout" | "kappa" | "quest" | "squad"; text: string; count: number; fir: boolean }[];
  /** How many you need for tracked quests, hideout and Kappa together. */
  total: number;
}

export interface AmmoStats {
  caliber: string;
  damage: number;
  /** Damage of all pellets together (buckshot), else the same as damage. */
  totalDamage: number;
  pen: number;
  armorDamage: number;
  /** 0–100. */
  frag: number;
  speed: number | null;
  tracer: boolean;
  /** Rough guide: armor class it handles well (pen ≥ 10 × class), 0–6. */
  goodVsClass: number;
  /** Other rounds of the same caliber, best penetration first (includes this one). */
  sameCaliber: { id: string; name: string; pen: number; damage: number; price: number | null }[];
}

export interface BarterOffer {
  kind: "get" | "use";
  trader: string;
  level: number;
  /** Quest that unlocks it, if any. */
  unlock: string | null;
  /** What you hand over, e.g. "2× Wires · 1× Bolts". */
  give: string;
  /** What you get, e.g. "1× Salewa". */
  get: string;
  /** Roubles the inputs cost at the cheapest buy price (null if some can't be priced). */
  cost: number | null;
  /** Roubles the rewards sell for (null if they can't be priced). */
  value: number | null;
}

export interface PriceSearchResult {
  query: string;
  items: PriceItem[];
  /** When this result was fetched from tarkov.dev (ms since epoch). */
  fetchedAt: number;
  error?: string;
}

export type OverlayMode = "passive" | "interactive";

/** API exposed to the renderer as window.overlay by the preload script. */
export interface OverlayBridge {
  getSettings(): Promise<Settings>;
  searchPrices(query: string): Promise<PriceSearchResult>;
  closePriceCheck(): void;
  onTogglePanels(cb: (visible: boolean) => void): void;
  onPriceCheck(cb: (open: boolean) => void): void;
  getRaidState(): Promise<RaidState>;
  onRaidState(cb: (state: RaidState) => void): void;
  getPlayerFix(): Promise<PlayerFix | null>;
  onPlayerFix(cb: (fix: PlayerFix) => void): void;
  onMinimapMode(cb: (mode: MinimapMode) => void): void;
  /** The zoom hotkey was pressed. */
  onMapZoom(cb: () => void): void;
  /** The mouse is over the full map: take mouse input there so the wheel and dragging work. */
  mapHover(on: boolean): void;
  getMapAssets(key: string): Promise<MapAssets | null>;
  onSettings(cb: (s: Settings) => void): void;
  getBetween(): Promise<BetweenData | null>;
  onBetweenVisible(cb: (visible: boolean) => void): void;
  /** Fired when new quest/flea events arrive, so the panels can refresh. */
  onBetweenChanged(cb: () => void): void;
  getQuests(): Promise<QuestsData | null>;
  setTracked(taskId: string, tracked: boolean): Promise<void>;
  setFavorite(taskId: string, favorite: boolean): Promise<void>;
  setStepDone(stepId: string, done: boolean): Promise<void>;
  closeQuestPicker(): void;
  getAmmoChart(): Promise<AmmoChart>;
  closeAmmoChart(): void;
  onAmmoChart(cb: (open: boolean) => void): void;
  openSettings(): void;
  onQuestPicker(cb: (open: boolean) => void): void;
  /** Tracking or ticks changed (here or from the logs). */
  onQuestsChanged(cb: () => void): void;
  /** A short message to show on screen (e.g. a failed quest to restart). */
  onNotify(cb: (n: OverlayNotice) => void): void;
  /** When your scav is ready again (ms since epoch), or null. */
  getScavReady(): Promise<number | null>;
  onScavReady(cb: (at: number | null) => void): void;
}

export interface OverlayNotice {
  /** test-sound only plays the chime. */
  kind: "quest-failed" | "info" | "test-sound";
  text: string;
}

/** Something the game logged that we keep track of between sessions. */
export type LogEvent =
  | { kind: "quest"; eventId: string; at: number; mode: SessionMode; taskId: string; status: "started" | "failed" | "finished" }
  | { kind: "flea-sold"; eventId: string; at: number; mode: SessionMode; itemId: string; count: number; roubles: number }
  | { kind: "flea-expired"; eventId: string; at: number; mode: SessionMode; itemId: string; count: number };

/** Everything the between-raid panels show. */
export interface BetweenData {
  mode: GameMode;
  quests: {
    active: { id: string; name: string; trader: string; maps: string[]; since: number; tracked: boolean }[];
    /** Quests the logs mention that tarkov.dev doesn't know (or couldn't be loaded). */
    unknown: number;
    keep: { name: string; count: number }[];
    finishedToday: number;
  };
  sales: {
    today: { name: string; count: number; roubles: number; at: number }[];
    expiredToday: { name: string; count: number }[];
    total: number;
  };
  crafts: { name: string; station: string; profit: number; perHour: number; hours: number }[];
  /** True when crafts are limited to your station levels (you've set them in Settings). */
  craftsFiltered: boolean;
  hideout: {
    /** You've set your station levels in Settings. */
    set: boolean;
    /** Next level of each station whose station prerequisites you meet. */
    next: { station: string; level: number; items: { name: string; count: number }[]; money: string[]; traders: string[]; skills: string[]; hours: number }[];
    /** Upgrades waiting on another station first. */
    blocked: { station: string; level: number; needs: string[] }[];
    /** All items the upgrades in `next` need, added up. */
    items: { name: string; count: number }[];
    maxed: number;
  };
  lastRaid: { mapName: string; queueSeconds: number | null; loadSeconds: number | null; raidSeconds: number | null; endedAt: number | null } | null;
  /** Quests that failed in the last week and haven't been restarted. */
  failed: { name: string; trader: string; at: number }[];
  /** Trader restock times (ISO), soonest first. */
  traders: { name: string; resetAt: string }[];
  /** Recent Goons sightings reported to tarkov.dev, newest first. */
  goons: { mapName: string; at: number }[];
  /** When your scav is ready again (ms since epoch), or null. */
  scavReadyAt: number | null;
  /** Your squad (Settings → Squad); null when you're not in one. */
  squad: SquadView | null;
  /** A game patch BSG announced in the last 2 days (data may be a bit off until tarkov.dev catches up). */
  patch: { title: string; at: number } | null;
  /** Set when tarkov.dev couldn't be reached and names/crafts may be missing. */
  error: string | null;
}

/** What one player still needs, shared with their squad. */
export interface SquadNeeds {
  /** Tracked and active quests (names). */
  quests: string[];
  /** Items for their open quest steps and next hideout upgrades. */
  items: { id: string; name: string; count: number; fir: boolean; for: string }[];
}

export interface SquadView {
  code: string;
  members: { name: string; updatedAt: string; needs: SquadNeeds }[];
  /** Why the last sync failed, if it did. */
  error: string | null;
}

/** One step of a quest, as tarkov.dev words it. */
export interface QuestStep {
  id: string;
  text: string;
  optional: boolean;
  /** tarkov.dev map keys this step happens on; empty = any map / not in raid. */
  mapKeys: string[];
  mapNames: string[];
  /** Keys needed: each entry lists alternatives ("A or B"). */
  keys: string[][];
  /** Found-in-raid hand-in. */
  fir: boolean;
  /** Ticked off by you in the quest picker. */
  done: boolean;
  /** Where on the map it happens (tarkov.dev zones / quest item spawns), game x/z. */
  spots: { mapKey: string; x: number; z: number }[];
}

export interface QuestInfo {
  id: string;
  name: string;
  trader: string;
  minLevel: number | null;
  kappa: boolean;
  wiki: string | null;
  /** Map names across all steps (or the quest's own map). */
  maps: string[];
  mapKeys: string[];
  /** From the game logs: null = never seen. */
  status: "started" | "finished" | "failed" | null;
  tracked: boolean;
  /** Starred: first in the quest picker; only in the tracker if also tracked. */
  favorite: boolean;
  steps: QuestStep[];
}

export interface QuestsData {
  mode: GameMode;
  /** Every quest tarkov.dev knows (favorites first, then tracked, then active, then the rest by name). */
  quests: QuestInfo[];
  /** Tracked ids that tarkov.dev couldn't name (data not loaded yet). */
  missing: number;
  error: string | null;
}

/** A hideout station and the level you said it's at (Settings → Hideout). */
export interface HideoutStationLevel {
  id: string;
  name: string;
  maxLevel: number;
  level: number;
}

export interface HideoutLevels {
  mode: GameMode;
  stations: HideoutStationLevel[];
  error: string | null;
}

export interface DisplayInfo {
  index: number;
  label: string;
}

export interface SaveResult {
  ok: boolean;
  settings: Settings;
  /** Problems, e.g. a hotkey another app already uses. Other changes are still saved. */
  errors: string[];
}

/** API exposed to the Settings window as window.settingsApi. */
export interface SettingsBridge {
  get(): Promise<Settings>;
  defaults(): Promise<Settings>;
  save(patch: unknown): Promise<SaveResult>;
  displays(): Promise<DisplayInfo[]>;
  /** Pause global hotkeys while recording a new one, so pressing it doesn't fire it. */
  pauseHotkeys(paused: boolean): void;
  openFolder(which: "settings" | "screenshots" | "logs"): void;
  /** False when running from source (npm start), where start-with-Windows can't apply. */
  isPackaged(): Promise<boolean>;
  hideout(): Promise<HideoutLevels>;
  setHideoutLevel(stationId: string, level: number): Promise<void>;
  /** The running version, e.g. "0.1.6". */
  version(): Promise<string>;
  /** Checks GitHub for a newer release right now. */
  checkUpdates(): Promise<UpdateCheck>;
  /** Choose a picture file for feedback; returns its file name, or null if cancelled. */
  feedbackPickShot(): Promise<{ name: string } | { error: string } | null>;
  /** Use the picture on the clipboard (e.g. from Win+Shift+S) for feedback. */
  feedbackPasteShot(): Promise<{ name: string } | { error: string }>;
  feedbackClearShot(): void;
  feedbackSend(input: FeedbackInput): Promise<FeedbackResult>;
  /** The tray's "Send feedback…" asks the Settings window to open the form. */
  onOpenFeedback(cb: () => void): void;
  /** Plays the alert chime on the overlay at the current volume. */
  testSound(): void;
  /** A new random squad code. */
  newSquadCode(): Promise<string>;
  /** Syncs with the squad now; returns who's in it or what went wrong. */
  squadStatus(): Promise<SquadView | null>;
  /** Backs up now; returns when the last backup happened or what went wrong. */
  backupStatus(): Promise<{ ok: boolean; message: string }>;
  /** Opens a credits / help link in the browser (only known sites). */
  openLink(url: string): void;
}

export interface FeedbackInput {
  type: "bug" | "idea" | "data";
  message: string;
  name: string;
  /** For wrong data: the item, quest or map it's about. */
  about?: string;
  /** Attach version, settings, raid state and recent overlay messages. */
  diagnostics: boolean;
}

export type FeedbackResult = { ok: true } | { ok: false; error: string };

export interface UpdateCheck {
  /** latest: nothing newer. downloading / ready: installed version. available: portable, download it yourself. */
  status: "latest" | "downloading" | "ready" | "available" | "error" | "dev";
  version: string | null;
  message: string;
}

/** API exposed to the access code window as window.unlockApi. */
export interface UnlockBridge {
  submit(code: string): Promise<{ ok: true } | { ok: false; error: string }>;
  quit(): void;
}

/** One round in the ammo chart. */
export interface AmmoRow {
  id: string;
  name: string;
  fullName: string;
  caliber: string;
  /** Per pellet. */
  damage: number;
  pellets: number;
  pen: number;
  armorDamage: number;
  /** Percent. */
  frag: number;
  speed: number | null;
  tracer: boolean;
  /** Cheapest buy price (trader or flea), roubles. */
  price: number | null;
}

export interface AmmoChart {
  mode: GameMode;
  rounds: AmmoRow[];
  error: string | null;
}
