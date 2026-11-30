-- 0.3.0: our own data stays safe, "Wrong data" feedback becomes fix suggestions, and squads.
-- Applied to the Supabase project on 2026-11-30. Safe to run again.

-- ---- 1. Our copy of the game data -------------------------------------------------------------
-- New small dataset "game": trader restock times, flea fee rates, base scav cooldown, Goons reports.
alter table public.datasets
  drop constraint if exists datasets_name_check,
  add constraint datasets_name_check check (name = any (array['traders', 'items', 'prices', 'maps', 'tasks', 'hideout', 'crafts', 'barters', 'game']));

-- While hold_until is in the future, the hourly sync leaves the dataset alone (set by restore_dataset).
alter table public.datasets add column if not exists hold_until timestamptz;

-- Sizes of what we have, so the sync can refuse a new copy that shrank a lot (sync-data only).
create or replace function public.dataset_stats(p_mode text)
returns table (name text, n int, hold_until timestamptz)
language sql stable security definer set search_path to '' as $$
  select d.name,
    case
      when jsonb_typeof(d.data) = 'array' then jsonb_array_length(d.data)
      when jsonb_typeof(d.data -> 'maps') = 'object' then (select count(*)::int from jsonb_object_keys(d.data -> 'maps'))
      when jsonb_typeof(d.data -> 'items') = 'object' then (select count(*)::int from jsonb_object_keys(d.data -> 'items'))
      when jsonb_typeof(d.data -> 'traders') = 'array' then jsonb_array_length(d.data -> 'traders')
      when jsonb_typeof(d.data) = 'object' then (select count(*)::int from jsonb_object_keys(d.data))
      else 0
    end,
    d.hold_until
  from public.datasets d where d.mode = p_mode;
$$;
revoke all on function public.dataset_stats(text) from public, anon, authenticated;
grant execute on function public.dataset_stats(text) to service_role;

-- A copy of every dataset each day, kept 14 days.
create table if not exists private.dataset_backups (
  day date not null,
  mode text not null,
  name text not null,
  data jsonb not null,
  updated_at timestamptz,
  primary key (day, mode, name)
);
alter table private.dataset_backups enable row level security;

create or replace function private.backup_datasets()
returns int language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  insert into private.dataset_backups (day, mode, name, data, updated_at)
    select current_date, d.mode, d.name, d.data, d.updated_at from public.datasets d
  on conflict (day, mode, name) do update set data = excluded.data, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  delete from private.dataset_backups where day < current_date - 14;
  return n;
end $$;

-- Puts a backed-up day back and holds it (default 7 days) so the hourly sync doesn't overwrite it.
-- Example: select private.restore_dataset('2026-11-29', 'pve', 'tasks');
-- To let the sync take over again: update public.datasets set hold_until = null where mode = 'pve' and name = 'tasks';
create or replace function private.restore_dataset(p_day date, p_mode text, p_name text, p_hold interval default interval '7 days')
returns text language plpgsql security definer set search_path to '' as $$
begin
  update public.datasets d set data = b.data, updated_at = now(), hold_until = now() + p_hold
    from private.dataset_backups b
    where b.day = p_day and b.mode = p_mode and b.name = p_name and d.mode = p_mode and d.name = p_name;
  if not found then return 'no backup for that day'; end if;
  return 'restored and held until ' || (now() + p_hold)::text;
end $$;

select cron.unschedule('backup-datasets') where exists (select 1 from cron.job where jobname = 'backup-datasets');
select cron.schedule('backup-datasets', '17 4 * * *', $$select private.backup_datasets()$$);
select private.backup_datasets();

-- ---- 2. "Wrong data" feedback becomes a fix suggestion ------------------------------------------
create table if not exists private.fix_suggestions (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  machine text,
  name text,
  about text,          -- the item, quest or map the player named
  message text not null,
  version text,
  status text not null default 'new' check (status in ('new', 'accepted', 'rejected')),
  fix_id bigint,
  note text
);
alter table private.fix_suggestions enable row level security;

-- Called by the feedback Edge Function only. Returns the suggestion number.
create or replace function public.feedback_suggest(p_machine text, p_name text, p_about text, p_message text, p_version text)
returns bigint language sql security definer set search_path to '' as $$
  insert into private.fix_suggestions (machine, name, about, message, version)
  values (left(p_machine, 100), left(p_name, 40), left(p_about, 120), left(p_message, 1500), left(p_version, 20))
  returning id;
$$;
revoke all on function public.feedback_suggest(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.feedback_suggest(text, text, text, text, text) to service_role;

-- What's waiting for you: select * from private.open_suggestions;
create or replace view private.open_suggestions as
  select id, created_at::date as day, name, about, message from private.fix_suggestions where status = 'new' order by id;

-- Turns suggestion #id into a fix (applied at the next hourly sync).
-- Example: select private.accept_suggestion(12, 'tasks', '5936d90786f7742b1420ba5b', '{"minPlayerLevel": 10}');
create or replace function private.accept_suggestion(p_id bigint, p_dataset text, p_target text, p_patch jsonb, p_mode text default 'both')
returns bigint language plpgsql security definer set search_path to '' as $$
declare s private.fix_suggestions; f bigint;
begin
  select * into s from private.fix_suggestions where id = p_id;
  if not found then raise exception 'no suggestion %', p_id; end if;
  insert into public.fixes (mode, dataset, target, patch, note, enabled)
    values (p_mode, p_dataset, p_target, p_patch, left('feedback #' || p_id || ' (' || coalesce(nullif(s.name, ''), 'anonymous') || '): ' || s.message, 500), true)
    returning id into f;
  update private.fix_suggestions set status = 'accepted', fix_id = f where id = p_id;
  return f;
end $$;

create or replace function private.reject_suggestion(p_id bigint, p_note text default null)
returns void language sql security definer set search_path to '' as $$
  update private.fix_suggestions set status = 'rejected', note = p_note where id = p_id;
$$;

-- ---- 3. Squads: friends see what each other still needs ----------------------------------------
create table if not exists private.squad_members (
  squad text not null,
  machine text not null,
  mode text not null check (mode in ('pve', 'regular')),
  name text not null,
  needs jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (squad, machine, mode)
);
alter table private.squad_members enable row level security;
create index if not exists squad_members_machine on private.squad_members (machine);

-- Called by the app every few minutes: saves this PC's needs in its squad and returns the others'.
-- Only activated PCs (with a key that isn't revoked) can use it. p_needs null = leave the squad.
create or replace function public.squad_sync(p_machine text, p_squad text, p_mode text, p_name text, p_needs jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare members jsonb;
begin
  if p_machine is null or length(p_machine) not between 8 and 100 then return jsonb_build_object('error', 'unknown'); end if;
  if not exists (
    select 1 from private.activations a join private.access_keys k on k.hash = a.key_hash
    where a.machine = p_machine and not k.revoked
  ) then return jsonb_build_object('error', 'unknown'); end if;
  if p_needs is null then
    delete from private.squad_members where machine = p_machine;
    return jsonb_build_object('members', '[]'::jsonb);
  end if;
  if p_squad !~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$' then return jsonb_build_object('error', 'code'); end if;
  if p_mode not in ('pve', 'regular') then return jsonb_build_object('error', 'mode'); end if;
  if length(p_needs::text) > 60000 then return jsonb_build_object('error', 'too big'); end if;

  delete from private.squad_members where updated_at < now() - interval '30 days';
  -- One squad per PC.
  delete from private.squad_members where machine = p_machine and squad <> p_squad;
  if not exists (select 1 from private.squad_members where squad = p_squad and machine = p_machine)
     and (select count(distinct machine) from private.squad_members where squad = p_squad) >= 10
  then return jsonb_build_object('error', 'full'); end if;

  insert into private.squad_members as m (squad, machine, mode, name, needs, updated_at)
    values (p_squad, p_machine, p_mode, left(coalesce(nullif(trim(p_name), ''), 'Squadmate'), 24), p_needs, now())
  on conflict (squad, machine, mode) do update set name = excluded.name, needs = excluded.needs, updated_at = now()
    where m.updated_at < now() - interval '10 seconds';

  select coalesce(jsonb_agg(jsonb_build_object('name', m.name, 'needs', m.needs, 'updatedAt', m.updated_at) order by m.name), '[]'::jsonb)
    into members
    from private.squad_members m
    where m.squad = p_squad and m.mode = p_mode and m.machine <> p_machine and m.updated_at > now() - interval '14 days';
  return jsonb_build_object('members', members);
end $$;
revoke all on function public.squad_sync(text, text, text, text, jsonb) from public;
grant execute on function public.squad_sync(text, text, text, text, jsonb) to anon, authenticated, service_role;
