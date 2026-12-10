-- Motor Wallah — live tables for the marketing and revenue admin screens
--
-- Run this once in Supabase → SQL Editor → New query → paste → Run. It is
-- idempotent, so re-running it after an update is safe.
--
-- Why: the admin screens for Spin & Win leads, dealer subscriptions and
-- finance/insurance commissions used the `app_records` document store, which is
-- owned per browser (`owner_id = auth.uid()`). A visitor's spin or a dealer's
-- upgrade written on one phone was invisible in the admin panel on another
-- device, and a status change made by an admin never reached the customer.
--
-- These three tables are shared:
--   spin_leads            every wheel play (public insert, staff read/update)
--   dealer_subscriptions  the Free / Premium tier (public read, staff write)
--   lead_commissions      commission per finance / insurance lead (staff only)
--
-- Nothing here drops or changes an existing table, row, policy or function.

-- ------------------------------------------------------------- spin leads
create table if not exists public.spin_leads (
  id          text        primary key,
  mobile      text        not null,
  prize_id    text        not null,
  prize       text        not null default '',
  code        text        not null default '',
  points      integer     not null default 0,
  status      text        not null default 'New'
                          check (status in ('New', 'Contacted', 'Closed')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists spin_leads_created_at_idx on public.spin_leads (created_at desc);
create index if not exists spin_leads_mobile_idx     on public.spin_leads (mobile);

alter table public.spin_leads enable row level security;

-- The wheel is played by visitors who are not signed in yet.
drop policy if exists "spin leads public insert" on public.spin_leads;
create policy "spin leads public insert" on public.spin_leads
  for insert to anon, authenticated
  with check (length(btrim(mobile)) between 10 and 15);

drop policy if exists "spin leads staff read" on public.spin_leads;
create policy "spin leads staff read" on public.spin_leads
  for select to authenticated
  using (public.is_staff());

drop policy if exists "spin leads staff update" on public.spin_leads;
create policy "spin leads staff update" on public.spin_leads
  for update to authenticated
  using (public.is_staff())
  with check (public.is_staff());

grant insert on public.spin_leads to anon, authenticated;
grant select, update on public.spin_leads to authenticated;

-- ------------------------------------------------------ dealer subscription
create table if not exists public.dealer_subscriptions (
  dealer_id   text        primary key,
  tier        text        not null default 'Free'
                          check (tier in ('Free', 'Premium')),
  updated_at  timestamptz not null default now()
);

alter table public.dealer_subscriptions enable row level security;

-- Every visitor must know which listings are Featured, so the read is public.
drop policy if exists "dealer subscriptions public read" on public.dealer_subscriptions;
create policy "dealer subscriptions public read" on public.dealer_subscriptions
  for select to anon, authenticated
  using (true);

drop policy if exists "dealer subscriptions staff write" on public.dealer_subscriptions;
create policy "dealer subscriptions staff write" on public.dealer_subscriptions
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

grant select on public.dealer_subscriptions to anon, authenticated;
grant insert, update, delete on public.dealer_subscriptions to authenticated;

-- --------------------------------------------------------- lead commissions
create table if not exists public.lead_commissions (
  lead_key       text          primary key,
  lead_type      text          not null,
  mobile         text          not null default '',
  customer_name  text          not null default '',
  vehicle_name   text          not null default '',
  amount         numeric(12,2) not null default 0,
  status         text          not null default 'Pending'
                               check (status in ('Pending', 'Received')),
  updated_at     timestamptz   not null default now()
);

create index if not exists lead_commissions_type_idx on public.lead_commissions (lead_type);

alter table public.lead_commissions enable row level security;

drop policy if exists "lead commissions staff only" on public.lead_commissions;
create policy "lead commissions staff only" on public.lead_commissions
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

grant select, insert, update, delete on public.lead_commissions to authenticated;

notify pgrst, 'reload schema';

-- ------------------------------------------------------------------ check
select
  (select count(*) from information_schema.tables
    where table_schema = 'public'
      and table_name in ('spin_leads', 'dealer_subscriptions', 'lead_commissions')) as tables_created,
  (select count(*) from pg_policies
    where schemaname = 'public'
      and tablename in ('spin_leads', 'dealer_subscriptions', 'lead_commissions')) as policies_created;
