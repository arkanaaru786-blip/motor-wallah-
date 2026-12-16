-- Motor Wallah — Service & Rate Master (services_master)
--
-- Run this once in Supabase → SQL Editor → New query → paste → Run. It is
-- idempotent, so re-running it after an update is safe. Run supabase/schema.sql
-- first: this file uses public.is_staff() and public.touch_updated_at().
--
-- What it creates
--   services_master   one row per service the master admin typed in
--                     /master-admin/service-master: service name, vehicle
--                     category, pricing type, base price and optional add-ons.
--                     The booking form, the workshop estimate checklist and
--                     the admin panel all read this table.
--
-- Who can do what
--   Anyone may read the rows — the customer booking form shows the services.
--   Only a staff member (a user id present in public.staff) may add, edit or
--   delete a service.

create table if not exists public.services_master (
  id           uuid        primary key default gen_random_uuid(),
  service_name text        not null,
  category     text        not null
               check (category in ('Car', 'Bike', 'Truck', 'Bus', 'Tractor', '3-Wheeler')),
  pricing_type text        not null default 'Fixed'
               check (pricing_type in ('Per Piece', 'Per Panel', 'Full Body', 'Hourly', 'Fixed')),
  base_price   integer     not null default 0 check (base_price >= 0),
  add_ons      jsonb       not null default '[]'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists services_master_category_idx
  on public.services_master (category, service_name);

drop trigger if exists services_master_touch on public.services_master;
create trigger services_master_touch before update on public.services_master
  for each row execute function public.touch_updated_at();

alter table public.services_master enable row level security;

drop policy if exists "services_master public read" on public.services_master;
create policy "services_master public read" on public.services_master
  for select to anon, authenticated
  using (true);

drop policy if exists "services_master staff write" on public.services_master;
create policy "services_master staff write" on public.services_master
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

grant select on public.services_master to anon, authenticated;
grant insert, update, delete on public.services_master to authenticated;
