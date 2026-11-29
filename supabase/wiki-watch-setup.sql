-- Moves the daily wiki check into Supabase. Paste into Supabase > SQL Editor and press Run.
create table if not exists private.job_runs (name text primary key, at timestamptz not null);

create or replace function public.job_claim(p_name text, p_gap interval)
returns boolean language plpgsql security definer set search_path to '' as $$
declare ok boolean;
begin
  insert into private.job_runs as j (name, at) values (p_name, now())
  on conflict (name) do update set at = now() where j.at < now() - p_gap
  returning true into ok;
  return coalesce(ok, false);
end $$;

create or replace function public.wiki_watch_put(p_rows jsonb)
returns integer language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  insert into public.wiki_watch (kind, title, url, summary, edited_at, task_id)
  select r->>'kind', r->>'title', r->>'url', left(r->>'summary', 500), (r->>'edited_at')::timestamptz, r->>'task_id'
  from jsonb_array_elements(p_rows) r
  on conflict (kind, title, coalesce(edited_at, 'epoch'::timestamptz)) do nothing;
  get diagnostics n = row_count;
  delete from public.wiki_watch w where w.kind = 'missing' and not w.reviewed
    and not exists (select 1 from jsonb_array_elements(p_rows) r where r->>'kind' = 'missing' and r->>'title' = w.title);
  return n;
end $$;

revoke all on function public.job_claim(text, interval) from public, anon, authenticated;
revoke all on function public.wiki_watch_put(jsonb) from public, anon, authenticated;
grant execute on function public.job_claim(text, interval) to service_role;
grant execute on function public.wiki_watch_put(jsonb) to service_role;

select cron.schedule('wiki-watch', '41 11 * * *',
  $$select net.http_post(url := 'https://mllbqbujfoeppjubjakj.supabase.co/functions/v1/wiki-watch', body := '{}'::jsonb, timeout_milliseconds := 120000)$$);
