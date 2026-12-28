-- Motor Wallah — Workshop services & rates (workshop_services)
--
-- Run this once in Supabase → SQL Editor → New query → paste → Run. It is
-- idempotent, so re-running it after an update is safe. Run supabase/schema.sql
-- first: this file uses public.touch_updated_at().
--
-- What it creates
--   workshop_services   one row per service or add-on that a workshop sets in
--                       its onboarding step or Workshop Portal → Services &
--                       Rates. Each workshop keeps its own rates, so booking
--                       shows the selected workshop's price, not the global
--                       services_master price.
--
-- Row shape
--   Service row: service_name + rate (rate 0 means "rate on request").
--   Add-on row:  add_on_name + add_on_price (service_name is null).
--   status:      pending → approved or rejected by the master admin.
--
-- Who can do what
--   Anyone may read the rows — the booking form shows the selected workshop's
--   approved rates. Signed-in app sessions may add, edit and delete rows;
--   workshop partner sign-in is handled by the app, not Supabase auth.

create table if not exists public.workshop_services (
  id               uuid        primary key default gen_random_uuid(),
  workshop_id      text        not null,
  service_name     text,
  rate             integer     not null default 0 check (rate >= 0),
  add_on_name      text,
  add_on_price     integer     not null default 0 check (add_on_price >= 0),
  trade            text,
  status           text        not null default 'pending'
                   check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text        not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint workshop_services_kind_check
    check ((service_name is not null and length(btrim(service_name)) > 0)
           or (add_on_name is not null and length(btrim(add_on_name)) > 0))
);

create index if not exists workshop_services_workshop_idx
  on public.workshop_services (workshop_id, service_name);

drop trigger if exists workshop_services_touch on public.workshop_services;
create trigger workshop_services_touch before update on public.workshop_services
  for each row execute function public.touch_updated_at();

alter table public.workshop_services enable row level security;

drop policy if exists "workshop_services public read" on public.workshop_services;
create policy "workshop_services public read" on public.workshop_services
  for select to anon, authenticated
  using (true);

drop policy if exists "workshop_services authenticated write" on public.workshop_services;
create policy "workshop_services authenticated write" on public.workshop_services
  for all to authenticated
  using (true)
  with check (true);

grant select on public.workshop_services to anon, authenticated;
grant insert, update, delete on public.workshop_services to authenticated;

notify pgrst, 'reload schema';
