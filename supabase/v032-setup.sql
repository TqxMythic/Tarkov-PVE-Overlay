-- 0.3.2: accuracy checks. Patch watcher (Steam), change watch and price spike guard (sync-data),
-- wiki compare (wiki-watch). Safe to run again.

-- ---- 1. Game patches from BSG's Steam announcements (patch-watch, hourly) -----------------------
create table if not exists public.game_patches (
  gid text primary key,         -- Steam news id
  app int not null,
  title text not null,
  url text,
  posted_at timestamptz not null,
  found_at timestamptz not null default now()
);
alter table public.game_patches enable row level security;  -- service role only; the app gets it via the "game" dataset

-- Saves new patch posts. When one was posted in the last 3 days, asks sync-data to refresh both
-- modes now (sync-data lets one call through its 45-minute wait for a newly found patch).
create or replace function public.patch_put(p_rows jsonb)
returns int language plpgsql security definer set search_path to '' as $$
declare n int; fresh int;
begin
  with ins as (
    insert into public.game_patches (gid, app, title, url, posted_at)
    select r->>'gid', (r->>'app')::int, left(r->>'title', 200), left(r->>'url', 500), (r->>'posted_at')::timestamptz
    from jsonb_array_elements(p_rows) r
    on conflict (gid) do nothing
    returning posted_at
  )
  select count(*), count(*) filter (where posted_at > now() - interval '3 days') into n, fresh from ins;
  if fresh > 0 then
    perform net.http_post(url := 'https://mllbqbujfoeppjubjakj.supabase.co/functions/v1/sync-data?mode=pve', body := '{}'::jsonb, timeout_milliseconds := 300000);
    perform net.http_post(url := 'https://mllbqbujfoeppjubjakj.supabase.co/functions/v1/sync-data?mode=regular', body := '{}'::jsonb, timeout_milliseconds := 300000);
  end if;
  return n;
end $$;
revoke all on function public.patch_put(jsonb) from public, anon, authenticated;
grant execute on function public.patch_put(jsonb) to service_role;

select cron.unschedule('patch-watch') where exists (select 1 from cron.job where jobname = 'patch-watch');
select cron.schedule('patch-watch', '7 * * * *',
  $$select net.http_post(url := 'https://mllbqbujfoeppjubjakj.supabase.co/functions/v1/patch-watch', body := '{}'::jsonb, timeout_milliseconds := 60000)$$);

-- ---- 2. What sync-data remembers between runs: fingerprints and held prices --------------------
create table if not exists private.sync_state (
  mode text primary key check (mode in ('pve', 'regular')),
  state jsonb not null,
  updated_at timestamptz not null default now()
);
alter table private.sync_state enable row level security;

create or replace function public.sync_state_get(p_mode text)
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select state from private.sync_state where mode = p_mode), '{}'::jsonb);
$$;
create or replace function public.sync_state_put(p_mode text, p_state jsonb)
returns void language sql security definer set search_path to '' as $$
  insert into private.sync_state (mode, state, updated_at) values (p_mode, p_state, now())
  on conflict (mode) do update set state = excluded.state, updated_at = now();
$$;
revoke all on function public.sync_state_get(text) from public, anon, authenticated;
revoke all on function public.sync_state_put(text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_state_get(text) to service_role;
grant execute on function public.sync_state_put(text, jsonb) to service_role;

-- ---- 3. Review list: what changed in tarkov.dev's data, and prices held back ---------------------
create table if not exists private.data_checks (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  mode text not null,
  dataset text not null,      -- tasks | hideout | locks | prices
  target text not null,       -- quest id, station/level, key item id, item id
  name text,
  change text not null,
  after_patch boolean not null default false,
  reviewed boolean not null default false
);
alter table private.data_checks enable row level security;
create index if not exists data_checks_open on private.data_checks (reviewed, created_at desc);

create or replace function public.data_checks_put(p_mode text, p_after_patch boolean, p_rows jsonb)
returns int language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  insert into private.data_checks (mode, dataset, target, name, change, after_patch)
  select p_mode, left(r->>'dataset', 20), left(r->>'target', 100), left(r->>'name', 120), left(r->>'change', 1000), coalesce(p_after_patch, false)
  from jsonb_array_elements(p_rows) r;
  get diagnostics n = row_count;
  delete from private.data_checks where (reviewed and created_at < now() - interval '60 days') or created_at < now() - interval '180 days';
  return n;
end $$;
revoke all on function public.data_checks_put(text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.data_checks_put(text, boolean, jsonb) to service_role;

-- ---- 4. Wiki compare: "wiki-differs" rows in wiki_watch -------------------------------------------
alter table public.wiki_watch drop constraint if exists wiki_watch_kind_check;
alter table public.wiki_watch add constraint wiki_watch_kind_check
  check (kind = any (array['edited', 'missing', 'key-edited', 'key-nolock', 'wiki-differs']));

create or replace function public.wiki_watch_put(p_rows jsonb)
returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  insert into public.wiki_watch as w (kind, title, url, summary, edited_at, task_id)
  select distinct on (r->>'kind', r->>'title', r->>'edited_at')
    r->>'kind', r->>'title', r->>'url', left(r->>'summary', 500), (r->>'edited_at')::timestamptz, r->>'task_id'
  from jsonb_array_elements(p_rows) r
  on conflict (kind, title, coalesce(edited_at, 'epoch'::timestamptz)) do update
    set summary = excluded.summary,
        -- A different disagreement than the one you looked at comes back for review.
        reviewed = w.reviewed and w.summary is not distinct from excluded.summary,
        created_at = case when w.summary is distinct from excluded.summary then now() else w.created_at end
    where w.kind = 'wiki-differs' and w.summary is distinct from excluded.summary;
  get diagnostics n = row_count;
  -- Rows that no longer apply go away (unless you've marked them reviewed).
  delete from public.wiki_watch w where w.kind in ('missing', 'wiki-differs') and not w.reviewed
    and not exists (select 1 from jsonb_array_elements(p_rows) r where r->>'kind' = w.kind and r->>'title' = w.title);
  return n;
end $$;
revoke all on function public.wiki_watch_put(jsonb) from public, anon, authenticated;
grant execute on function public.wiki_watch_put(jsonb) to service_role;

-- ---- 5. One list to review -----------------------------------------------------------------------
-- select * from private.to_review;
-- Done with one: update private.data_checks set reviewed = true where id = 123;
--                update public.wiki_watch set reviewed = true where id = 45;
create or replace view private.to_review as
  select 'change' as source, id, created_at::date as day, mode || ' ' || dataset as what, name, change as details,
         case when after_patch then 'after a patch' else 'no patch: check this' end as note
    from private.data_checks where not reviewed
  union all
  select 'wiki', id, created_at::date, 'wiki ' || kind, title, summary, url
    from public.wiki_watch where not reviewed and kind = 'wiki-differs'
  order by day desc, source, what;

-- ---- 6. Housekeeping: the app's keys can only read, never truncate ---------------------------------
revoke truncate, references, trigger on public.datasets, public.fixes, public.wiki_watch from anon, authenticated;
