-- Motor Wallah — audit fix migration
--
-- Adds the vehicle_approvals columns used by Master Admin Vehicle Approvals,
-- customer Sell listings and the public BUY page. Safe to re-run.
-- Run in Supabase → SQL Editor after supabase/admin-features.sql and
-- supabase/sell-listings.sql.

alter table public.vehicle_approvals
  add column if not exists featured boolean not null default false;

alter table public.vehicle_approvals
  add column if not exists description text not null default '';

alter table public.vehicle_approvals
  add column if not exists image_urls text[] not null default '{}';

create index if not exists vehicle_approvals_featured_idx
  on public.vehicle_approvals (featured desc, decided_at desc);

-- Ask PostgREST to pick up the new columns immediately.
notify pgrst, 'reload schema';
