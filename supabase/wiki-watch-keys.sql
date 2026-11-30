-- 0.2.4: wiki watch also checks key pages. Run once after wiki-watch-setup.sql (already applied to the live project).
alter table public.wiki_watch drop constraint wiki_watch_kind_check;
alter table public.wiki_watch add constraint wiki_watch_kind_check check (kind = any (array['edited','missing','key-edited','key-nolock']));

create or replace function public.wiki_watch_put(p_rows jsonb)
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare n int;
begin
  insert into public.wiki_watch (kind, title, url, summary, edited_at, task_id)
  select r->>'kind', r->>'title', r->>'url', left(r->>'summary', 500), (r->>'edited_at')::timestamptz, r->>'task_id'
  from jsonb_array_elements(p_rows) r
  on conflict (kind, title, coalesce(edited_at, 'epoch'::timestamptz)) do nothing;
  get diagnostics n = row_count;
  -- standing problems that the latest run no longer sees are fixed upstream: drop them
  delete from public.wiki_watch w where w.kind in ('missing','key-nolock') and not w.reviewed
    and not exists (select 1 from jsonb_array_elements(p_rows) r where r->>'kind' = w.kind and r->>'title' = w.title);
  return n;
end $function$;

-- Names of keys that tarkov.dev places on a map lock (for the wiki cross-check).
create or replace function public.lock_key_names(p_mode text default 'pve')
 returns text[] language sql stable security definer set search_path to ''
as $$
  select coalesce(array_agg(distinct i.data->(x->>'keyId')->>'name') filter (where i.data->(x->>'keyId')->>'name' is not null), '{}')
  from public.datasets m
  cross join lateral jsonb_each(m.data->'locks') l
  cross join lateral jsonb_array_elements(l.value) x
  join public.datasets i on i.name = 'items' and i.mode = p_mode
  where m.name = 'maps' and m.mode = p_mode
$$;
revoke all on function public.lock_key_names(text) from public, anon, authenticated;
grant execute on function public.lock_key_names(text) to service_role;
