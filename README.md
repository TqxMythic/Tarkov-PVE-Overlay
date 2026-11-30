# Tarkov PVE Overlay (starter)

A transparent, always-on-top, click-through overlay for Escape from Tarkov PVE, built with Electron + TypeScript.
Right now it does six things:

- **Status strip** (top right): the map you're on, PVE or PVP, raid state (menus, matching, in raid, raid over),
  time in raid, and the two in-game Tarkov clock times. After a raid it shows queue, load and raid times.
- **"Detected" banner** (top centre) for a few seconds when a map finishes loading.
- **Map** (`F6`): press once for a round mini map centred on you, again for the full map, again to hide it.
  Hold `F6` to peek at the full map; it goes back when you let go.
  Your position and facing come from the filename of your latest in-game screenshot, so the dot moves each
  time you press Tarkov's screenshot key. It shows PMC/shared extracts and the nearest one with its distance.
- **Between-raid panels** (`F8`, and by themselves when a raid ends): your tracked and active quests, the
  found-in-raid items they need, what to build next in your hideout, the most profitable crafts you can run,
  today's flea sales, and your last raid.
- **Ammo chart** (`F11`): every round by caliber with damage, penetration, armor damage, frag, speed and
  price, and a 0–6 score for how well it goes through each armor class. Search, or click a column to sort.
- **Quest tracker** (`F9` to pick quests): the steps of the quests you track, with the keys you need, in a
  panel at the top left. In raid it narrows to the map you're on.
- **Squads** (Settings → Squad): friends with the same squad code see what each other still needs for
  tracked quests and hideout upgrades, in the between-raid panels and as "Keep" in the price check. Only those
  items and a squad name go through the overlay's own server, from activated PCs.
- **Alerts** (Settings → Alerts): chimes when a raid is found and when it starts, a scav cooldown timer on the
  status strip, and a reminder when a quest fails. Trader restock times and Goons sightings show between raids.
- **TarkovTracker sync** (optional): with your own token, quests the logs say you finished or failed and steps
  you tick are marked on TarkovTracker too, and Import reads your progress from it.
- **Price check** (`F5`): type an item name and get the PVE flea 24h average, price per slot, best trader,
  where to sell it, and which quests need it. For ammo it adds pen, damage, armor damage, frag chance, which
  armor classes it handles, and the other rounds of that caliber with their prices. It also lists trader
  barters that give the item (and whether that beats the flea) and barters you can trade it into. The flea fee
  and what you'd get after it are shown, and "best place to sell" counts the fee. Data comes
  from the free tarkov.dev API (`gameMode: pve`), cached for 5 minutes.

![Price check demo](docs/demo-price-check.png)
![In-raid strip](docs/demo-in-raid.png)
![Mini map](docs/demo-minimap.png)
![Full map](docs/demo-fullmap.png)
![Between-raid panels](docs/demo-between.png)
![Quest picker](docs/demo-quest-picker.png)
![Quest tracker in raid](docs/demo-quest-tracker.png)
![Quest spots on the full map](docs/demo-quest-map.png)

## Quest tracker

Press `F9` to open the quest picker. It lists the quests the game logs say you have active; type to search all
quests by name, trader or map. Use the arrow keys and `Enter` to track or untrack one. Click the ☆ to favorite a quest: favorites stay at the top of the list but only show in the tracker if you also track them. The
right side shows the selected quest's steps, the keys each step needs, its level and whether Kappa needs it.
Click a step to tick it off once you've done it. `Esc` hands input back to the game.

The tracked quests then sit in a panel at the top left:

- **In menus:** every tracked quest with its open steps, and the map each step is on.
- **Once a map loads and in raid:** only quests with something to do on that map, and only those steps. Steps
  for other maps fold into "+1 on other maps". You can turn this narrowing off in Settings.
- **Between raids (`F8`):** tracked quests and their steps head the Quests panel.
- **On the map (`F6`):** where your tracked steps happen shows as khaki diamonds, using tarkov.dev's quest
  zones and quest-item spawn points. The full map labels each one, and both maps show the nearest one and how
  far away it is. Steps you tick off disappear. Some steps (kill anywhere, hand-ins) have no spot.

A quest stops being tracked by itself when the logs say you handed it in or failed it. Turn on **Track new
quests by themselves** in Settings to have quests you start tracked automatically.

Tarkov doesn't log progress on single steps (kills, items found), so ticking steps off is up to you. The
steps' wording comes from tarkov.dev and is cached for a day.

## Between-raid panels

- **Quests:** Tarkov logs a message whenever a quest starts, fails or is handed in. The overlay saves those
  (in `%APPDATA%\tarkov-pve-overlay\progress.json`, PVE and PVP separately) and, the first time it runs,
  reads the older log folders Tarkov keeps, so you start with a list. Quests you took before those logs
  existed won't show until they next change. Names, maps and "keep" items come from tarkov.dev.
- **Hideout:** set each station's level once in Settings → **Hideout** (separately for PVE and PVP). The panel
  then lists the next upgrades you can build, cheapest-looking first, with their items, money, trader and skill
  needs and build time; the ones still waiting on another station; and every item those upgrades need added
  up ("Keep for hideout"). Tarkov doesn't log hideout upgrades, so update the levels in Settings when you build.
- **Best crafts:** profit per hour at current PVE (or PVP) prices: what the result sells for, minus what the
  inputs cost, before flea fees. Once your station levels are set, only crafts your hideout can run are shown.
- **Flea sales:** what sold today and for how much, plus expired offers, from the same log messages.
- **Last raid:** queue, load and raid times.

They open by themselves when a raid ends and close when the next map loads (you can turn that off in
Settings). `F8` shows or hides them any time.

## How the map works

Every time you press Tarkov's screenshot key (Print Screen by default), the game saves a screenshot to
`Documents\Escape From Tarkov\Screenshots` and puts your coordinates and facing in the filename. The overlay
reads only that filename, the same trick tarkov.dev, TarkovMonitor and Overwolf's Tarkov Mapper use. It never
presses the key for you, because a macro sending input to the game is exactly the kind of thing to avoid.
Bind the screenshot key to a spare mouse button if you want quick fixes.

- Screenshots the overlay reads are moved to the **Recycle Bin** a few seconds later, so they don't pile up.
  You can turn this off in Settings.
- The footer shows how old your position is ("fix 0:42 ago"), so you never trust a stale dot.
- Map art and extract positions come from tarkov.dev and are cached in `%APPDATA%\tarkov-pve-overlay\map-cache`
  after the first download. Customs, Factory, Woods, Shoreline, Interchange, Reserve, Lighthouse, Streets,
  Ground Zero and Terminal have map art. The Lab and Labyrinth don't have it yet.
- Shape, size and zoom of the mini map are in Settings.

## How raid detection works

The overlay reads the log files Tarkov writes to `<EFT install>\Logs\log_<date>\` (the same approach as
TarkovMonitor): `Session mode: Pve`, the map being loaded, matching, `GameStarted` and the end-of-raid
notification. It finds the install folder from the launcher's or Steam's registry entry, then falls back to
`C:\Battlestate Games\EFT`. If the strip says **Game logs not found**, set `eftLogsPath` in the settings file
to your install folder, e.g. `"D:\\Games\\EFT"` (double backslashes in JSON).

Tarkov doesn't write these logs during a raid, so the overlay knows when a raid starts and ends but nothing
that happens inside it. Price checks automatically follow the mode the logs report (PVE or PVP).

## Run it (Windows)

**Easiest:** download `Tarkov-PVE-Overlay-<version>-portable.exe` from the
[Releases page](https://github.com/TqxMythic/Tarkov-PVE-Overlay/releases) and double-click it. It asks for
the access code you were given the first time. No install or Node.js needed. Windows
may say "Windows protected your PC" because the file isn't code-signed: click **More info → Run anyway**.
The first launch opens Settings; after that the overlay lives in the tray (bottom right). Turn on
**Start with Windows** in Settings → Startup if you want it running every time you sign in.

**From source** (to change the code): you need [Node.js](https://nodejs.org) 22 or newer.

```powershell
cd "$HOME\Documents\Websites\tarkov overlay"
npm install
npm start          # real tarkov.dev prices
npm run demo       # sample data, opens the price check right away (works offline)
```

Run Tarkov in **Borderless windowed** mode. In exclusive Fullscreen, Windows draws the game above every other
window, so no normal overlay can show.

## Hotkeys

| Key | What it does |
|---|---|
| `F5` | Open / close price check. While open, the overlay takes your keyboard and mouse. |
| `Esc` | Close price check and hand input back to the game. |
| `F6` | Map: tap for off → mini map → full map → off. Hold to peek at the full map until you let go. |
| `F7` | Hide / show all panels. |
| `F8` | Between-raid panels. |
| `F9` | Quest picker. While open, the overlay takes your keyboard and mouse; `Esc` closes it. |

Everything else passes straight through to the game: the window ignores the mouse and never takes focus
unless the price check or quest picker is open. Quit from the tray icon (bottom right of the taskbar).

Hotkeys are registered system-wide, so while the overlay runs the game won't see them.

## Settings

Right-click the tray icon → **Settings…** (or start the app again while it's running). Everything applies to
the overlay live and saves automatically:

- **Look:** panel opacity, overall size of panels and text, Tarkov clock on/off, "Detected" banner on/off,
  and whether the between-raid panels open by themselves after a raid.
- **Quests:** the tracked-quests panel on/off, only this map's quests in raid, and tracking new quests by themselves.
- **Hideout:** each station's level, for the profile (PVE or PVP) you're playing.
- **Map:** circle or square mini map, mini map size, zoom (how many metres it shows around you), full map size,
  tracked quest spots on/off, hold-to-peek on/off, and whether the map starts on.
- **Hotkeys:** click a key and press the new one. A key another app already uses, or one that clashes with
  another overlay key, is refused and the old one is kept.
- **Startup:** start with Windows (in the .exe only, not from source).
- **Game:** PVE or PVP prices (until the logs say which), which monitor the overlay sits on.
- **Folders:** Tarkov install/Logs folder, Screenshots folder, and whether read screenshots go to the Recycle Bin.

![Settings window](docs/settings-window.png)

Settings live in `%APPDATA%\tarkov-pve-overlay\settings.json` if you'd rather edit the file; use
**Reload settings file** in the tray menu afterwards.

## Access codes

The .exe asks for an access code once per PC. Codes are kept in `access-codes.json` as salted hashes, so the
codes themselves aren't in the download or in this repo.

```powershell
npm run code -- add friends          # makes a random code like ABCD-EFGH-JKLM and prints it
npm run code -- add clan MYCODE      # or pick your own (use something long)
npm run code -- remove friends       # revoke: anyone who used it is asked again in the next version
npm run code -- list
```

Rebuild with `npm run dist` after a change and upload the new .exe. Running from source (`npm start`) never
asks; add `--require-code` to test the screen. This keeps casual people out, but it isn't real copy
protection: the source is public, and anyone can build it without the check.

## Build the .exe

```powershell
npm run dist             # installer (Start menu + desktop shortcut) and portable .exe, in release\
npm run dist:portable    # just the portable .exe
```

To publish a new version, bump `version` in `package.json` and commit, then on GitHub open **Actions →
Release → Run workflow**. It builds both .exe files on Windows and attaches them to a Release named after the
version (pushing a tag like `v0.1.1` does the same).

Both are unsigned, so Windows SmartScreen warns the first time. Signing needs a paid code-signing certificate.

## Project layout

```
src/
  main/main.ts        window, click-through, hotkeys, tray, IPC
  main/tarkovApi.ts   tarkov.dev GraphQL price search + cache + demo data
  main/logWatcher.ts  finds and follows the game logs, parses raid state
  main/screenshotWatcher.ts  position + facing from screenshot filenames
  main/mapData.ts     where each map's SVG sits in game coordinates (from tarkov.dev)
  main/mapAssets.ts   downloads and caches map SVGs and extracts
  main/progress.ts    quest progress and flea sales saved from the logs
  main/tarkovData.ts  quests, crafts and item names from tarkov.dev (cached)
  main/between.ts     builds the between-raid panels (craft profit maths lives here)
  main/quests.ts      quest steps for the quest picker and tracker
  main/holdKey.ts     tap vs hold on the map key
  main/queries.ts     every tarkov.dev query, checked against their schema by `npm test`
  main/settings.ts    settings.json in %APPDATA%\tarkov-pve-overlay
  preload/preload.ts  the only bridge between the page and Electron (window.overlay)
  renderer/           index.html, styles.css, renderer.ts (the panels)
  settings/           the Settings window (settings.html, settings.css, settings.ts)
  preload/settingsPreload.ts  bridge for the Settings window
  shared/types.ts     types shared by all three
```

## Tests

`npm test` builds the app and checks the log parser (raid states, quest and flea messages), screenshot
filename parsing, price check ammo and barter maths, craft profit maths, hideout upgrades, quest steps and tracking, tap vs hold on the map key, and every tarkov.dev query against tarkov.dev's published schema
(`test/fixtures/tarkov-schema.graphql`).

## Staying on the safe side of BSG's rules

PVE uses the same client, EULA and BattlEye as PVP, so a PVE ban is an account ban. This overlay only uses
what tools like TarkovMonitor, tarkov.dev and the Overwolf Tarkov apps have used openly for years:

- **OK:** a normal always-on-top window, public web APIs, reading files the game writes to disk (logs,
  screenshot filenames). Hold-to-peek asks Windows whether the map key is still down (`GetAsyncKeyState`,
  via the `koffi` library), the same thing push-to-talk apps do. It doesn't hook the keyboard or touch the game.
- **Never:** reading or writing game memory, injecting into the game or its renderer (DirectX hooks,
  ReShade-style), reading network traffic, reading the screen for gameplay info, macros that press game keys,
  or showing hidden/datamined information.


## Credits

- Prices, quests, hideout, crafts, barters, ammo and map data: [tarkov.dev](https://tarkov.dev) (the-hideout).
  `test/fixtures/tarkov-schema.graphql` is copied from
  [the-hideout/tarkov-api](https://github.com/the-hideout/tarkov-api) (GPL-3.0) so tests can check queries offline.
- Map art: tarkov.dev's SVG maps by Shebuka and the tarkov.dev team, downloaded at runtime, not bundled.
  **Maps by [tarkov.dev](https://tarkov.dev), licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).**
  Because of that licence the overlay is free and must stay non-commercial. The credit is shown in
  Settings → About and in every release's notes.
- Optional progress sync uses [TarkovTracker](https://tarkovtracker.org)'s public API with each player's own token.
- Log line formats and screenshot-position parsing follow
  [TarkovMonitor](https://github.com/the-hideout/TarkovMonitor).

Not affiliated with Battlestate Games. Escape from Tarkov is a trademark of Battlestate Games.

## Next steps

1. **Try it on a real install** and send anything that looks off: the map dot position, raid detection, quest
   and flea messages from your logs, and whether holding `F6` peeks on your PC.
2. Optional: move to Tauri later for a smaller download; the renderer code carries over.
