// Version history shown by the "What's new" button in Settings. Newest first.
// Plain browser script (no imports), loaded before settings.js. Add an entry with every release.
const CHANGELOG: { version: string; date: string; changes: string[] }[] = [
  { version: "0.3.5", date: "2026-11-30", changes: [
    "When an update has downloaded, a pop-up asks to Restart now or Later. It never shows during a raid or while loading into one; Later asks again after your next raid.",
  ] },
  { version: "0.3.4", date: "2026-11-30", changes: [
    "Fixed: after a long play session the raid timer could keep running after a raid ended (extract, death or MIA) until you restarted the overlay. The game starts a new log file once one gets big, and the overlay now follows it.",
    "A raid that somehow never ends is cleared after 3 hours.",
    "Feedback diagnostics now say whether you have the installed or portable version, to help with update problems.",
  ] },
  { version: "0.3.3", date: "2026-11-30", changes: [
    "Small wording tidy-ups in Settings, the price check and the between-raid panels.",
  ] },
  { version: "0.3.2", date: "2026-11-30", changes: [
    "When Battlestate posts a patch on Steam, the overlay's server refreshes the game data within the hour. For 2 days after, the between-raid panels say data may be a bit off (Settings → Patch day note).",
    "Flea prices that suddenly jump or drop 5× are held back until the next hourly check confirms them, so one odd listing doesn't throw off the price check.",
    "Quests, hideout upgrades and key spots are checked against the Tarkov wiki and against the previous day's data, so mistakes are found and fixed faster.",
  ] },
  { version: "0.3.1", date: "2026-11-30", changes: [
    "Your quests, ticked steps, hideout levels and flea sales are backed up to the overlay's own server by themselves. On a new PC, type your backup code (Settings → Backup) once and everything comes back. You can turn the backup off.",
  ] },
  { version: "0.3.0", date: "2026-11-30", changes: [
    "Squads: friends who enter the same squad code (Settings → Squad) see what each other still needs for tracked quests and hideout upgrades. The price check says Keep when a squadmate needs an item, and the between-raid panels list their needs.",
    "Sound alerts when a raid is found and when it starts, so you can tab out while you queue (Settings → Alerts). Every new extra can be turned on or off in Settings.",
    "Scav timer: after a scav raid the status panel counts down until your scav is ready, then chimes.",
    "A reminder on screen when a quest fails, and failed quests at the top of the between-raid Quests panel, so you remember to restart them.",
    "Trader restock times and recent Goons sightings in the between-raid panels.",
    "The price check shows the flea fee and what you actually get, and Best place to sell now counts the fee.",
    "Route trail: a dashed line on the map through the spots you took position screenshots at this raid (Settings → Map).",
    "Wrong data feedback now asks which item, quest or map it's about, so fixes from players reach everyone faster.",
    "The overlay keeps its own daily backup of the game data and refuses a broken update, so it keeps working if the data source has a bad day.",
    "Credits: maps by tarkov.dev (CC BY-NC-SA 4.0), in Settings → About.",
  ] },
  { version: "0.2.7", date: "2026-11-30", changes: [
    "Faster price check: it no longer stalls for a few seconds once an hour while prices refresh. Old prices show at once and new ones load in the background.",
    "Prices now come as a small hourly download instead of the full 5 MB item list.",
    "If the internet or a data server hangs, the overlay gives up after a short wait and uses its saved copy instead of freezing.",
    "Smoother full map: dragging just slides the map, and zooming with the wheel draws once per frame.",
    "Hiding the panels (F7) now hides the overlay window completely, so it isn't sitting over the game at all.",
    "Quicker first start: old game logs are read without the very large backend log.",
    "A warning in the status panel if a Tarkov patch changes the game's logs and raids stop being detected.",
  ] },
  { version: "0.2.6", date: "2026-11-30", changes: [
    "Send feedback straight to the developer: Settings → Send feedback, or the tray menu. Pick Bug, Idea or Wrong data, and add your Discord name, a screenshot (paste or choose a file) and diagnostics if you like.",
  ] },
  { version: "0.2.5", date: "2026-11-30", changes: [
    "Pick the colour of the quest spots and their names on the mini and full map (Settings → Map).",
    "This \"What's new\" list in Settings.",
  ] },
  { version: "0.2.4", date: "2026-11-30", changes: [
    "Price check (F5) says Keep, Maybe or Sell for each item, from your tracked quests, hideout upgrades and Kappa quests.",
    "Loot spots on the maps: safes, PC blocks, hidden stashes, medcases and weapon boxes (weapon boxes off at first).",
    "Locked doors with their key: marked rooms in red, keys your tracked quests need in gold.",
    "The full map lists each boss's spawn chance at the bottom.",
  ] },
  { version: "0.2.3", date: "2026-11-30", changes: ["The raid timer also stops when you die, not only when you extract."] },
  { version: "0.2.2", date: "2026-11-30", changes: [
    "Zoom on the full map: F4 zooms in on you (1× → 2× → 4×); with a cursor, scroll to zoom, drag to move, double-click to reset.",
    "Boss skulls sit at each real spawn spot (Knight and Sanitar on Shoreline were shown between spots).",
  ] },
  { version: "0.2.1", date: "2026-11-30", changes: ["Scav sniper areas on the maps (red outlines with a scope icon), with their own switch."] },
  { version: "0.2.0", date: "2026-11-30", changes: ["Minefields on the maps: hatched outlines with a mine icon."] },
  { version: "0.1.9", date: "2026-11-30", changes: ["Access keys are checked online, and each new key works on one PC."] },
  { version: "0.1.8", date: "2026-11-29", changes: ["Fixed boss skulls not showing for people who already had map data saved."] },
  { version: "0.1.7", date: "2026-11-29", changes: ["Red skulls where bosses can spawn, with each boss's spawn chance."] },
  { version: "0.1.6", date: "2026-11-29", changes: ["Check for updates button in Settings → Startup, with the version you have."] },
  { version: "0.1.5", date: "2026-11-29", changes: ["Ammo chart (F11): every round by caliber with damage, penetration, armor damage, frag, speed, price and armor class 1–6."] },
  { version: "0.1.4", date: "2026-11-29", changes: ["Favorite quests: click ☆ in the quest picker (F9) to keep a quest at the top."] },
  { version: "0.1.3", date: "2026-11-29", changes: [
    "The raid timer stops when a PVE raid ends.",
    "F10 opens and closes Settings, and the quest picker has a Settings button.",
  ] },
  { version: "0.1.2", date: "2026-11-29", changes: [
    "Automatic updates for the installed version; the portable .exe tells you when a new version is out.",
    "Data comes from the overlay's own database first, with a public backup source.",
  ] },
  { version: "0.1.1", date: "2026-11-29", changes: ["Hideout, quests, crafts, prices and extracts load again after the old data service went down."] },
  { version: "0.1.0", date: "2026-11-29", changes: ["First release: price check, mini and full map with extracts, tracked quests and quest picker, hideout and best crafts, between-raid panels and raid timer."] },
];
