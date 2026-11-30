# Overlay database (Supabase project "Tarkov-PVE-Overlay")

- `datasets`: what the app reads (publishable key, read-only). One row per mode + dataset.
  `prices` (since 0.2.7) holds just the prices from `items` (a few hundred KB): the app refreshes it hourly
  and the full `items` row only daily. Allowed names are in the `datasets_name_check` constraint (prices-setup.sql).
- `fixes`: our corrections, applied on every sync. `target` = item / quest / station id
  (`questId/objectiveId` for one quest step, map normalizedName for maps); `patch` is merged in;
  `{"_delete": true}` removes the target.
- `wiki_watch`: daily review list from the Tarkov wiki (Wiki watch workflow).

Hourly refresh: pg_cron jobs `sync-data-pve` (:23) and `sync-data-regular` (:33) call the
`sync-data` Edge Function. It refreshes a mode at most once every 45 minutes, so it needs no secret.

To change the function: edit `functions/sync-data/main.ts`, run `node scripts/build-edge.mjs`
(bundles the app's builders into `index.ts`), and deploy `index.ts`.

## Daily wiki watch

Edge Function `wiki-watch` (supabase/functions/wiki-watch/index.ts, plain file, no bundling) runs daily at 11:41 UTC
from pg_cron job `wiki-watch`. It fills `public.wiki_watch` through `wiki_watch_put` (service role only) and runs at most
once every 20 hours (`job_claim`). Setup SQL: wiki-watch-setup.sql. The GitHub "Wiki watch" workflow is a manual backup.

## Access keys

Keys live in `private.access_keys`; activations in `private.activations` (setup: access-keys-setup.sql). The app
calls `public.activate_key(hash, machine, version)` with the salted SHA-256 of the key; each key works on `max_uses`
PCs. Run these in the Supabase SQL editor:

- New keys: `select * from private.new_keys(3, 'for Alex');` (third argument: PCs per key, default 1). Each key is shown once.
- Who activated what: `select * from private.key_report;`
- Turn a key off: `select private.revoke_key('TPO-XXXX-XXXX-XXXX-XXXX');`
- Allow more PCs on a key: `update private.access_keys set max_uses = 8 where label = 'starter';`

access-codes.json (scripts/access-code.mjs) is now only an offline fallback for activation.

## 0.3.0: backups, fix suggestions, squads (`v030-setup.sql`)

- **Our own copy stays safe.** `sync-data` refuses a new tarkov.dev copy with more than 15% fewer entries than
  ours (`src/main/syncGuard.ts`) and says so in its reply (`kept`). Every dataset is backed up daily at 04:17
  UTC into `private.dataset_backups` (14 days kept). To put a day back and stop the sync overwriting it for a week:
  `select private.restore_dataset('2026-11-29', 'pve', 'tasks');`
  To let the sync take over again: `update public.datasets set hold_until = null where mode = 'pve' and name = 'tasks';`
  The app also falls back to an old database copy if tarkov.dev is down.
- **New dataset `game`:** trader restock times, flea fee rates, base scav cooldown and Goons reports.
- **Wrong data → fix suggestions.** Each "Wrong data" report is saved in `private.fix_suggestions` and its
  number is in the Discord post. See open ones with `select * from private.open_suggestions;`, then
  `select private.accept_suggestion(12, 'tasks', '<task id>', '{"minPlayerLevel": 10}');` (becomes a row in
  `public.fixes`, applied at the next hourly sync) or `select private.reject_suggestion(12, 'why');`.
- **Squads.** `public.squad_sync` (callable with the anon key, but only by activated PCs) stores each PC's
  needs in `private.squad_members` and returns its squadmates'. Codes look like `ABCD-EFGH-JKLM`; 10 PCs per
  squad; rows unused for 30 days are removed.

## 0.3.1: progress backup (`v031-setup.sql`)

`public.progress_sync` (anon key, activated PCs only) keeps each player's progress in
`private.progress_backups`, keyed by the SHA-256 of their private backup code (the code itself never
leaves their PC). Backups unused for a year are removed.

## 0.3.2: accuracy checks (`v032-setup.sql`)

- **Patch watcher.** Edge Function `patch-watch` (plain file) runs hourly at :07 (pg_cron `patch-watch`). It reads
  BSG's Steam announcements for Escape from Tarkov (app 3932890) and the PVE Zone (4091290) through the public
  Steam Web API and saves patch / hotfix / wipe / maintenance posts to `public.game_patches` (title, link, date).
  A new one posted in the last 3 days makes `patch_put` call `sync-data` for both modes, and `sync-data` lets that
  call through its 45-minute wait once. The newest patch goes into the `game` dataset (`patch`), and the app shows
  a note in the F8 panels for 2 days (setting `show.patchNotice`).
- **Change watch.** `sync-data` keeps a fingerprint of every quest (level, trader, items, kill counts), hideout
  level and key lock in `private.sync_state`. Differences since the last sync go to `private.data_checks`
  (`after_patch` is true when BSG posted a patch in the last 3 days, so the change is expected).
- **Price spike guard.** A flea price (24 h average, or last low) that moved 5× or more since the last sync is kept at
  the old value until the next sync sees the same new price (or 6 hours pass). Items under 2,000 ₽ aren't held. Held
  prices are listed in `private.data_checks` too. The daily backups keep 14 days of prices if you need to look back.
- **Wiki compare.** `wiki-watch` (now bundled like `sync-data`: edit `main.ts`, run `node scripts/build-edge.mjs`,
  deploy `index.ts`) reads every quest page it can match and compares the giver, items to find / hand over and kill
  counts with ours. Disagreements are `wiki-differs` rows in `wiki_watch` (facts only, no wiki text).

Everything to look at is in one list: `select * from private.to_review;`
Mark one done with `update private.data_checks set reviewed = true where id = 123;` or
`update public.wiki_watch set reviewed = true where id = 45;`. To fix the data, add a row to `public.fixes`
(or accept a feedback suggestion) as before.
