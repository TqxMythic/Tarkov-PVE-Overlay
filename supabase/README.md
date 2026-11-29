# Overlay database (Supabase project "Tarkov-PVE-Overlay")

- `datasets`: what the app reads (publishable key, read-only). One row per mode + dataset.
- `fixes`: our corrections, applied on every sync. `target` = item / quest / station id
  (`questId/objectiveId` for one quest step, map normalizedName for maps); `patch` is merged in;
  `{"_delete": true}` removes the target.
- `wiki_watch`: daily review list from the Tarkov wiki (Wiki watch workflow).

Hourly refresh: pg_cron jobs `sync-data-pve` (:23) and `sync-data-regular` (:33) call the
`sync-data` Edge Function. It refreshes a mode at most once every 45 minutes, so it needs no secret.

To change the function: edit `functions/sync-data/main.ts`, run `node scripts/build-edge.mjs`
(bundles the app's builders into `index.ts`), and deploy `index.ts`.
