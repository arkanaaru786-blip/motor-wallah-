-- ---------------------------------------------------------------------------
-- Exchange flow: requests, walkaround video, instant quote and dealer offers.
--
-- Run this once in the Supabase SQL editor, AFTER supabase/admin-features.sql,
-- supabase/sell-listings.sql and supabase/vehicle-videos.sql. Safe to re-run.
--
-- What it creates
--   exchange_requests  one row per customer exchange request: old vehicle,
--                      instant quote range, photo condition notes, walkaround
--                      video, wanted vehicle and contact.
--   exchange_offers    one row per dealer offer on an exchange request
--                      (price + notes). The seller picks one; admin sees who
--                      offered what.
--
-- Who can do what
--   The Exchange form, the dealer portal and the seller's offer list all run
--   without a Supabase login (sessions are device-local in this project), so
--   these two tables allow select/insert/update to anon + authenticated with
--   basic value checks. Do not store private documents here.
-- ---------------------------------------------------------------------------

create table if not exists public.exchange_requests (
  id                 uuid        primary key default gen_random_uuid(),
  category           text        not null default '',
  category_label     text        not null default '',
  brand              text        not null default '',
  model              text        not null default '',
  year               integer     not null default 0,
  km                 integer     not null default 0,
  fuel               text        not null default '',
  transmission       text        not null default '',
  condition          text        not null default 'Good',
  old_vehicle        text        not null default '',
  valuation_low      integer     not null default 0,
  valuation_high     integer     not null default 0,
  valuation_notes    jsonb       not null default '[]'::jsonb,
  photo_urls         jsonb       not null default '[]'::jsonb,
  photo_notes        jsonb       not null default '[]'::jsonb,
  video_url          text        not null default '',
  video_summary      text        not null default '',
  video_highlights   jsonb       not null default '[]'::jsonb,
  video_ai_status    text        not null default '',
  new_vehicle_id     text        not null default '',
  new_vehicle_name   text        not null default '',
  new_vehicle_price  integer     not null default 0,
  difference         integer     not null default 0,
  name               text        not null default '',
  mobile             text        not null default '',
  city               text        not null default '',
  status             text        not null default 'Open'
                                 check (status in ('Open', 'Offer Accepted', 'Confirmed', 'Closed')),
  chosen_offer_id    text        not null default '',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table if not exists public.exchange_offers (
  id             uuid        primary key default gen_random_uuid(),
  request_id     uuid        not null references public.exchange_requests(id) on delete cascade,
  dealer_id      text        not null default '',
  dealer_name    text        not null default '',
  showroom       text        not null default '',
  dealer_email   text        not null default '',
  price          integer     not null,
  notes          text        not null default '',
  status         text        not null default 'Submitted'
                             check (status in ('Submitted', 'Chosen', 'Not Chosen')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists exchange_requests_created_at_idx on public.exchange_requests (created_at desc);
create index if not exists exchange_requests_category_idx on public.exchange_requests (category);
create index if not exists exchange_offers_request_idx on public.exchange_offers (request_id);
create index if not exists exchange_offers_dealer_idx on public.exchange_offers (dealer_id);

drop trigger if exists exchange_requests_touch on public.exchange_requests;
create trigger exchange_requests_touch before update on public.exchange_requests
  for each row execute function public.touch_updated_at();

drop trigger if exists exchange_offers_touch on public.exchange_offers;
create trigger exchange_offers_touch before update on public.exchange_offers
  for each row execute function public.touch_updated_at();

alter table public.exchange_requests enable row level security;
alter table public.exchange_offers enable row level security;

drop policy if exists "exchange requests public read" on public.exchange_requests;
create policy "exchange requests public read" on public.exchange_requests
  for select to anon, authenticated using (true);

drop policy if exists "exchange requests public insert" on public.exchange_requests;
create policy "exchange requests public insert" on public.exchange_requests
  for insert to anon, authenticated
  with check (
    length(btrim(name)) between 2 and 120
    and length(btrim(mobile)) between 8 and 20
  );

drop policy if exists "exchange requests public update" on public.exchange_requests;
create policy "exchange requests public update" on public.exchange_requests
  for update to anon, authenticated
  using (true) with check (true);

drop policy if exists "exchange offers public read" on public.exchange_offers;
create policy "exchange offers public read" on public.exchange_offers
  for select to anon, authenticated using (true);

drop policy if exists "exchange offers public insert" on public.exchange_offers;
create policy "exchange offers public insert" on public.exchange_offers
  for insert to anon, authenticated
  with check (price > 0 and length(btrim(dealer_id)) between 1 and 80);

drop policy if exists "exchange offers public update" on public.exchange_offers;
create policy "exchange offers public update" on public.exchange_offers
  for update to anon, authenticated
  using (true) with check (true);

grant select, insert, update on public.exchange_requests to anon, authenticated;
grant select, insert, update on public.exchange_offers to anon, authenticated;
