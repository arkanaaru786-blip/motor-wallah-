-- ---------------------------------------------------------------------------
-- Workshop upgrade: duty toggle, capacity, live tracking and pickup penalty.
--
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- The website keeps workshop profiles and enquiries in the shared
-- app_records collections, and mirrors the new operational fields here for the
-- shops table so the workshop state is queryable server-side.
-- ---------------------------------------------------------------------------

alter table public.shops
  add column if not exists duty_on boolean not null default true;
alter table public.shops
  add column if not exists parking_capacity integer not null default 0;
alter table public.shops
  add column if not exists active_enquiries integer not null default 0;

-- Workshop pickup policy (Admin Settings → Workshop pickup policy)
insert into public.site_settings (key, value) values
  ('workshop_pickup_hours',      '48'::jsonb),
  ('workshop_pickup_grace_hours', '24'::jsonb),
  ('workshop_penalty_per_day',   '200'::jsonb)
on conflict (key) do nothing;

-- Every workshop is ON duty by default. A workshop turns this OFF from its
-- portal dashboard to stop receiving new enquiries.
update public.shops set duty_on = true where duty_on is null;

select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'shops' and column_name = 'duty_on') as duty_column,
  (select count(*) from public.site_settings
    where key in ('workshop_pickup_hours', 'workshop_pickup_grace_hours', 'workshop_penalty_per_day')) as policy_rows;
