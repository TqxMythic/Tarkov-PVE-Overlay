-- 0.3.1: each player's quest progress is backed up automatically, so it follows them to a new PC.
-- Safe to run again.

-- One row per backup code (the app keeps the code; only its SHA-256 is stored here).
create table if not exists private.progress_backups (
  id text primary key,            -- sha256 hex of the player's backup code
  machine text not null,          -- PC that saved it last
  data jsonb not null,            -- { changedAt, modes: { pve, regular } }
  updated_at timestamptz not null default now()
);
alter table private.progress_backups enable row level security;

-- Called by the app in the background: with p_data it saves the backup, then returns what's stored.
-- With p_data null it only reads. Only activated PCs (key not revoked) can use it.
create or replace function public.progress_sync(p_machine text, p_id text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare stored jsonb;
begin
  if p_machine is null or length(p_machine) not between 8 and 100 then return jsonb_build_object('error', 'unknown'); end if;
  if not exists (
    select 1 from private.activations a join private.access_keys k on k.hash = a.key_hash
    where a.machine = p_machine and not k.revoked
  ) then return jsonb_build_object('error', 'unknown'); end if;
  if p_id !~ '^[0-9a-f]{64}$' then return jsonb_build_object('error', 'code'); end if;
  if p_data is not null then
    if length(p_data::text) > 400000 then return jsonb_build_object('error', 'too big'); end if;
    insert into private.progress_backups as b (id, machine, data, updated_at)
      values (p_id, p_machine, p_data, now())
    on conflict (id) do update set machine = excluded.machine, data = excluded.data, updated_at = now();
  end if;
  select data into stored from private.progress_backups where id = p_id;
  -- Backups nobody has used for a year are removed.
  delete from private.progress_backups where updated_at < now() - interval '365 days';
  return jsonb_build_object('data', stored);
end $$;
revoke all on function public.progress_sync(text, text, jsonb) from public;
grant execute on function public.progress_sync(text, text, jsonb) to anon, authenticated, service_role;
