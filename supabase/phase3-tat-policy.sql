-- ---------------------------------------------------------------------------
-- Motor Wallah — Phase 3 core, auto-parts policy and payouts
--
-- Run once in the Supabase SQL editor after supabase/orders-helpdesk.sql.
-- Every statement is additive and guarded, so re-running it changes nothing.
-- ---------------------------------------------------------------------------

-- 1. Workshop level, skills and verification -------------------------------
alter table public.shops
  add column if not exists workshop_level integer not null default 1
    check (workshop_level in (1, 2, 3)),
  add column if not exists workshop_type text not null default 'Quick'
    check (workshop_type in ('Quick', 'Advanced')),
  add column if not exists skills text[] not null default '{}',
  add column if not exists vehicle_category text[] not null default '{}',
  add column if not exists service_types text[] not null default '{}',
  add column if not exists pincode text,
  add column if not exists verification_status text not null default 'pending'
    check (verification_status in ('pending', 'verified')),
  add column if not exists kyc_note text,
  add column if not exists verified_at timestamptz,
  add column if not exists commission_rate numeric(5,2) not null default 0
    check (commission_rate >= 0 and commission_rate <= 100);

create index if not exists shops_verification_idx
  on public.shops (verification_status, updated_at desc);

-- 2. Services — the TAT source of truth ------------------------------------
-- TAT is a property of the service. `required_workshop_level` is eligibility
-- only; it never changes the delivery promise.
create table if not exists public.services (
  id                     uuid primary key default gen_random_uuid(),
  service_name           text not null unique,
  department             text not null default 'mechanical',
  standard_tat           text not null
                         check (standard_tat in ('2-4 Hours', 'Same Day', '2-5 Days', '3-7 Days')),
  standard_tat_hours     integer not null check (standard_tat_hours > 0),
  required_workshop_level integer not null default 1
                         check (required_workshop_level in (1, 2, 3)),
  is_active              boolean not null default true,
  created_at             timestamptz not null default now()
);

insert into public.services
  (service_name, department, standard_tat, standard_tat_hours, required_workshop_level)
values
  ('Periodic/General Service', 'mechanical', 'Same Day', 24, 1),
  ('General Service', 'mechanical', 'Same Day', 24, 1),
  ('Foam Wash & Detailing', 'car-wash', '2-4 Hours', 4, 1),
  ('Detailing & Car Spa', 'detailing', '2-4 Hours', 4, 1),
  ('Electrical & Battery', 'electrical', 'Same Day', 24, 1),
  ('Brakes & Tyres', 'mechanical', 'Same Day', 24, 2),
  ('AC Repair & Gas Refill', 'electrical', '2-5 Days', 120, 2),
  ('Suspension & Steering', 'mechanical', '2-5 Days', 120, 2),
  ('Clutch & Chain Sprocket', 'mechanical', '2-5 Days', 120, 2),
  ('Denting & Painting', 'painting', '2-5 Days', 120, 2),
  ('Engine & Transmission Work', 'mechanical', '3-7 Days', 168, 3),
  ('Engine Tuning & Overhauling', 'mechanical', '3-7 Days', 168, 3),
  ('Gearbox & Differential', 'mechanical', '3-7 Days', 168, 3),
  ('Hydraulics Repair', 'mechanical', '3-7 Days', 168, 3)
on conflict (service_name) do update
  set department = excluded.department,
      standard_tat = excluded.standard_tat,
      standard_tat_hours = excluded.standard_tat_hours,
      required_workshop_level = excluded.required_workshop_level;

-- 3. Bookings --------------------------------------------------------------
create table if not exists public.bookings (
  id                  uuid primary key default gen_random_uuid(),
  enquiry_ref         text unique,
  tracking_id         text unique,
  shop_id             uuid references public.shops (id) on delete set null,
  service_id          uuid references public.services (id) on delete set null,
  service_name        text not null,
  vehicle_category    text,
  vehicle_number      text,
  customer_name       text,
  customer_mobile     text,
  status              text not null default 'New',
  -- Filled by a trigger from the service, never from the workshop.
  standard_tat        text,
  tat_due_at          timestamptz,
  accepted_at         timestamptz,
  delivered_at        timestamptz,
  tat_breached        boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists bookings_shop_idx on public.bookings (shop_id, created_at desc);
create index if not exists bookings_service_idx on public.bookings (service_name, created_at desc);

-- The deadline is derived, so it can never drift from the service TAT.
create or replace function public.set_booking_tat()
returns trigger
language plpgsql
as $$
declare
  v_hours integer;
  v_label text;
begin
  select standard_tat_hours, standard_tat
    into v_hours, v_label
    from public.services
   where service_name = new.service_name
   limit 1;

  if v_hours is not null then
    new.standard_tat := v_label;
    new.tat_due_at := coalesce(new.accepted_at, new.created_at) + make_interval(hours => v_hours);
    new.tat_breached := new.delivered_at is not null and new.delivered_at > new.tat_due_at;
  end if;
  return new;
end;
$$;

drop trigger if exists bookings_set_tat on public.bookings;
create trigger bookings_set_tat
  before insert or update on public.bookings
  for each row execute function public.set_booking_tat();

-- 4. Order payment columns used by /api/razorpay-webhook --------------------
alter table public.orders
  add column if not exists payment_status text not null default 'pending'
    check (payment_status in ('pending', 'paid', 'failed')),
  add column if not exists razorpay_payment_id text,
  add column if not exists paid_amount numeric(12,2),
  add column if not exists paid_at timestamptz;

create unique index if not exists orders_razorpay_payment_idx
  on public.orders (razorpay_payment_id)
  where razorpay_payment_id is not null;

-- 5. Payouts — commission per department and partner payouts ----------------
create table if not exists public.payouts (
  id             uuid primary key default gen_random_uuid(),
  department     text not null
                 check (department in ('Parts', 'Decor', 'Service', 'Finance')),
  partner_id     text,
  partner_name   text,
  reference      text,
  gross_amount   numeric(12,2) not null default 0 check (gross_amount >= 0),
  commission     numeric(12,2) not null default 0 check (commission >= 0),
  payable        numeric(12,2) not null default 0 check (payable >= 0),
  status         text not null default 'pending'
                 check (status in ('pending', 'approved', 'paid')),
  note           text,
  created_at     timestamptz not null default now(),
  paid_at        timestamptz
);

create index if not exists payouts_department_idx
  on public.payouts (department, created_at desc);

-- 6. RLS: shops and payout rows are staff-only; services are public reading --
alter table if exists public.services enable row level security;
alter table if exists public.payouts enable row level security;
alter table if exists public.bookings enable row level security;

drop policy if exists services_public_read on public.services;
create policy services_public_read on public.services
  for select using (is_active = true);

drop policy if exists payouts_staff_only on public.payouts;
create policy payouts_staff_only on public.payouts
  for all using (public.is_staff()) with check (public.is_staff());
