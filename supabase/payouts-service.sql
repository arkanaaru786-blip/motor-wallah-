-- Motor Wallah — Payouts and service commissions (cross-device)
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- `payouts` already exists (supabase/phase3-tat-policy.sql). This adds the
-- stable payout key the app uses (`Payout-<department>-<reference>`), a
-- `updated_at` column, and lets a paid workshop enquiry write its Service
-- commission row while the admin desk alone can mark it paid.

alter table public.payouts add column if not exists payout_key text;
alter table public.payouts add column if not exists updated_at timestamptz not null default now();
alter table public.payouts add column if not exists created_at timestamptz not null default now();
alter table public.payouts add column if not exists paid_at timestamptz;

create unique index if not exists payouts_payout_key_idx on public.payouts (payout_key);
create index if not exists payouts_department_idx on public.payouts (department, created_at desc);

-- lead_commissions (finance / insurance) already exists; keep it idempotent here.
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

alter table public.payouts enable row level security;
alter table public.lead_commissions enable row level security;

-- Role helper: only admin/super_admin staff may change payout state.
create or replace function public.is_staff_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.staff
    where user_id = auth.uid()
      and lower(role) in ('admin', 'super_admin')
  );
$$;

grant execute on function public.is_staff_admin() to authenticated;

-- All staff read every payout.
drop policy if exists payouts_staff_only on public.payouts;
drop policy if exists "payouts staff all" on public.payouts;
drop policy if exists "payouts staff read" on public.payouts;
create policy "payouts staff read"
  on public.payouts for select
  to authenticated
  using (public.is_staff());

-- Only admin/super_admin manage payout rows, including the paid mark.
drop policy if exists "payouts admin insert" on public.payouts;
create policy "payouts admin insert"
  on public.payouts for insert
  to authenticated
  with check (public.is_staff_admin());

drop policy if exists "payouts admin update" on public.payouts;
create policy "payouts admin update"
  on public.payouts for update
  to authenticated
  using (public.is_staff_admin())
  with check (public.is_staff_admin());

drop policy if exists "payouts admin delete" on public.payouts;
create policy "payouts admin delete"
  on public.payouts for delete
  to authenticated
  using (public.is_staff_admin());

-- A paid workshop enquiry may add its Service commission row from the customer
-- or workshop browser, but it must start as pending.
drop policy if exists "payouts service insert" on public.payouts;
create policy "payouts service insert"
  on public.payouts for insert
  to authenticated
  with check (department = 'Service' and status = 'pending');

-- Staff read/update lead commissions.
drop policy if exists "lead commissions staff only" on public.lead_commissions;
create policy "lead commissions staff only"
  on public.lead_commissions for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

grant select, insert, update on public.payouts to authenticated;
grant select, insert, update, delete on public.lead_commissions to authenticated;

notify pgrst, 'reload schema';
