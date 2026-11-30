-- Access keys in the overlay's database: one key per person, logged when activated.
-- The app sends only a salted SHA-256 of the key (same salt as src/main/access.ts), never the key itself.

create table if not exists private.access_keys (
  hash text primary key,
  label text not null default '',
  max_uses int not null default 1,          -- how many PCs may activate it
  revoked boolean not null default false,
  note text,
  created_at timestamptz not null default now()
);
create table if not exists private.activations (
  id bigint generated always as identity primary key,
  key_hash text not null references private.access_keys(hash) on delete cascade,
  machine text not null,                    -- random id the app makes once per PC
  app_version text,
  activated_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (key_hash, machine)
);
alter table private.access_keys enable row level security;
alter table private.activations enable row level security;

-- The starter key you already handed out (sent to 6 people, you included).
insert into private.access_keys (hash, label, max_uses, note)
values ('67a6733fe86d19d7690051f278f6474a143dbad3fe4c62647f958722c81b2aa2', 'starter', 6, 'sent to 6 people incl. owner')
on conflict (hash) do nothing;

-- Called by the app: activates a key on a PC, or checks in a PC that already has it.
-- Returns ok | used (no uses left) | revoked | unknown.
create or replace function public.activate_key(p_hash text, p_machine text, p_version text default null)
returns text language plpgsql security definer set search_path to '' as $$
declare k private.access_keys;
begin
  if p_hash !~ '^[0-9a-f]{64}$' or length(coalesce(p_machine, '')) not between 8 and 100 then return 'unknown'; end if;
  select * into k from private.access_keys where hash = p_hash;
  if not found then return 'unknown'; end if;
  if k.revoked then return 'revoked'; end if;
  update private.activations set last_seen = now(), app_version = left(p_version, 20)
    where key_hash = p_hash and machine = p_machine;
  if found then return 'ok'; end if;
  perform 1 from private.access_keys where hash = p_hash for update;
  if (select count(*) from private.activations where key_hash = p_hash) >= k.max_uses then return 'used'; end if;
  insert into private.activations (key_hash, machine, app_version) values (p_hash, p_machine, left(p_version, 20));
  return 'ok';
end $$;
revoke all on function public.activate_key(text, text, text) from public;
grant execute on function public.activate_key(text, text, text) to anon, authenticated;

-- KEY GENERATOR (run in the SQL editor): select * from private.new_keys(3, 'for Alex');
-- Shows each new key once; only its hash is stored. Third argument = PCs per key (default 1).
create or replace function private.new_keys(p_count int default 1, p_label text default '', p_uses int default 1)
returns table (key text, label text) language plpgsql set search_path to '' as $$
declare abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; c text; i int; n int;
begin
  for n in 1 .. least(greatest(p_count, 1), 50) loop
    b := extensions.gen_random_bytes(16);
    c := 'TPO';
    for i in 0 .. 15 loop
      if i % 4 = 0 then c := c || '-'; end if;
      c := c || substr(abc, (get_byte(b, i) % 32) + 1, 1);
    end loop;
    insert into private.access_keys (hash, label, max_uses)
    values (encode(sha256(convert_to('tarkov-pve-overlay:access:v1:' || replace(c, '-', ''), 'UTF8')), 'hex'), p_label, p_uses);
    key := c; label := p_label;
    return next;
  end loop;
end $$;

-- WHO ACTIVATED WHAT (run in the SQL editor): select * from private.key_report;
create or replace view private.key_report as
select k.label, k.created_at::date as created, count(a.id) as activated, k.max_uses, k.revoked,
       min(a.activated_at) as first_activated, max(a.last_seen) as last_seen, k.note, left(k.hash, 8) as key_id
from private.access_keys k left join private.activations a on a.key_hash = k.hash
group by k.hash order by k.created_at;

-- REVOKE a key (run in the SQL editor): select private.revoke_key('TPO-XXXX-XXXX-XXXX-XXXX');
create or replace function private.revoke_key(p_key text) returns boolean language sql set search_path to '' as $$
  update private.access_keys set revoked = true
  where hash = encode(sha256(convert_to('tarkov-pve-overlay:access:v1:' || upper(regexp_replace(p_key, '[\s-]+', '', 'g')), 'UTF8')), 'hex')
  returning true;
$$;
revoke all on function private.new_keys(int, text, int) from public;
revoke all on function private.revoke_key(text) from public;
