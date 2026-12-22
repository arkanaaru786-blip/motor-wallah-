-- ---------------------------------------------------------------------------
-- Instant AI valuation for Sell Vehicle listings.
--
-- Run this once in the Supabase SQL editor, AFTER supabase/admin-features.sql,
-- supabase/sell-listings.sql and supabase/vehicle-videos.sql. Safe to re-run.
--
-- The Sell wizard stores the indicative price range it showed the seller
-- (valuation_low / valuation_high, in rupees), the condition the seller picked
-- and the basic photo condition notes. Master Admin sees them on the listing,
-- and the BUY card carries the "Instant Quote" badge when a range is present.
-- ---------------------------------------------------------------------------

alter table public.vehicle_approvals
  add column if not exists valuation_low integer not null default 0;

alter table public.vehicle_approvals
  add column if not exists valuation_high integer not null default 0;

alter table public.vehicle_approvals
  add column if not exists valuation_condition text not null default '';

alter table public.vehicle_approvals
  add column if not exists valuation_notes text[] not null default '{}';
