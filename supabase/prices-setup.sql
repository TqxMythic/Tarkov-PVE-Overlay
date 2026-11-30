-- 0.2.7: the sync also saves a small "prices" dataset (prices only, from the items dataset) so the
-- app can refresh prices hourly and download the 5 MB item list only once a day.
-- Applied to the Supabase project on 2026-11-30.
alter table public.datasets
  drop constraint datasets_name_check,
  add constraint datasets_name_check check (name = any (array['traders', 'items', 'prices', 'maps', 'tasks', 'hideout', 'crafts', 'barters']));
