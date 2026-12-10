-- Motor Wallah — Phase 4 (Marketing) & Phase 5 (Revenue)
--
-- Run this once in Supabase → SQL Editor → New query → paste → Run. It is
-- idempotent, so re-running it after an update is safe.
--
-- What it adds
--   profiles.loyalty_points       the wallet balance shown on the account page
--   dealers.subscription_tier     Free / Premium (Premium = Featured listings)
--   leads.commission_earned       finance / insurance commission in rupees
--   leads.commission_status       Pending / Received
--   spin_leads                    one row per Spin & Win play
--
-- The running site already keeps wallets, dealer tiers and recorded commissions
-- in `app_records` (the same replicated store every other feature uses), so it
-- works before this migration runs. These columns and the table are the durable
-- reporting copy for staff queries and future server-side jobs. Nothing in the
-- app reads a column that this file does not create, and nothing here changes
-- or drops an existing row, policy or function.

-- ---------------------------------------------------------------- loyalty
alter table public.profiles
  add column if not exists loyalty_points integer not null default 0;

comment on column public.profiles.loyalty_points is
  'Loyalty wallet balance in rupees (1 point = ₹1 of platform-fee waiver).';

-- --------------------------------------------------------- dealer tiers
alter table public.dealers
  add column if not exists subscription_tier text not null default 'Free';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'dealers_subscription_tier_check'
  ) then
    alter table public.dealers
      add constraint dealers_subscription_tier_check
      check (subscription_tier in ('Free', 'Premium'));
  end if;
end $$;

create index if not exists dealers_subscription_tier_idx
  on public.dealers (subscription_tier);

comment on column public.dealers.subscription_tier is
  'Free or Premium. Premium dealers get the Featured badge and rank first on /buy.';

-- ------------------------------------------------- finance/insurance commission
alter table public.leads
  add column if not exists commission_earned numeric(12, 2) not null default 0,
  add column if not exists commission_status text not null default 'Pending';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'leads_commission_status_check'
  ) then
    alter table public.leads
      add constraint leads_commission_status_check
      check (commission_status in ('Pending', 'Received'));
  end if;
end $$;

comment on column public.leads.commission_earned is
  'Commission Motor Wallah earns on a finance or insurance lead, in rupees.';
comment on column public.leads.commission_status is
  'Pending until the partner pays, then Received.';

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

notify pgrst, 'reload schema';

-- ------------------------------------------------------------------ check
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'loyalty_points') as profiles_loyalty_points,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'dealers'
      and column_name = 'subscription_tier') as dealers_subscription_tier,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'leads'
      and column_name in ('commission_earned', 'commission_status')) as lead_commission_columns,
  (select count(*) from information_schema.tables
    where table_schema = 'public' and table_name = 'spin_leads') as spin_leads_table;
