-- Spin & Win — one spin per mobile number per day.
--
-- The wheel asks for a slot before it turns. A new row means the spin is
-- allowed; a duplicate key means the number already spun today, on this device
-- or any other. Until this table exists the wheel still blocks a second spin
-- on the same device, so the feature works either way.
--
-- Run this file in the Supabase SQL editor once.

create table if not exists public.spin_daily (
  mobile      text not null,
  spin_date   date not null default ((now() at time zone 'Asia/Kolkata')::date),
  created_at  timestamptz not null default now(),
  primary key (mobile, spin_date)
);

create index if not exists spin_daily_date_idx on public.spin_daily (spin_date desc);

alter table public.spin_daily enable row level security;

-- A visitor may add their own slot. No read, update or delete for the public:
-- the mobile numbers stay private and the primary key does the blocking.
drop policy if exists "spin daily public insert" on public.spin_daily;
create policy "spin daily public insert" on public.spin_daily
  for insert to anon, authenticated
  with check (true);

drop policy if exists "spin daily staff read" on public.spin_daily;
create policy "spin daily staff read" on public.spin_daily
  for select to authenticated
  using (public.is_staff());

grant insert on public.spin_daily to anon, authenticated;
grant select on public.spin_daily to authenticated;

select exists (
  select 1 from information_schema.tables
  where table_schema = 'public' and table_name = 'spin_daily'
) as spin_daily_table;
