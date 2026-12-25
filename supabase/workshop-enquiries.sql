-- Motor Wallah — Workshop enquiries (cross-device)
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Before this table, workshop enquiries lived only in the per-browser
-- `app_records` collection `mw_workshop_enquiries_v1`, so a workshop on another
-- device could never see a customer's booking. Every enquiry is now a real row.
--
-- The full record is stored in `data` (jsonb) so no field is lost, and the main
-- fields are also columns for reporting and RLS checks.

create table if not exists public.workshop_enquiries (
  id                    text primary key,
  customer_id           uuid default auth.uid() references auth.users (id) on delete set null,
  customer_name         text not null default '',
  mobile                text not null default '',
  vehicle_category      text not null default '',
  vehicle_model         text not null default '',
  reg_no                text not null default '',
  trade                 text not null default '',
  service_type          text not null default '',
  problem               text not null default '',
  photos                jsonb not null default '[]'::jsonb,
  voice_note            jsonb,
  city                  text not null default '',
  pincode               text not null default '',
  lat                   double precision,
  lng                   double precision,
  status                text not null default 'New',
  assigned_workshop_id  text,
  accepted_at           timestamptz,
  estimate              jsonb,
  otp_state             jsonb not null default '{}'::jsonb,
  payment_state         jsonb not null default '{}'::jsonb,
  tracking_status       text,
  data                  jsonb not null default '{}'::jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists workshop_enquiries_created_idx
  on public.workshop_enquiries (created_at desc);
create index if not exists workshop_enquiries_workshop_idx
  on public.workshop_enquiries (assigned_workshop_id, status);
create index if not exists workshop_enquiries_customer_idx
  on public.workshop_enquiries (customer_id, created_at desc);

alter table public.workshop_enquiries enable row level security;

-- Customer: insert own enquiry, read own enquiries.
drop policy if exists "workshop enquiries customer insert" on public.workshop_enquiries;
create policy "workshop enquiries customer insert"
  on public.workshop_enquiries for insert
  to authenticated
  with check (customer_id = auth.uid());

drop policy if exists "workshop enquiries customer read" on public.workshop_enquiries;
create policy "workshop enquiries customer read"
  on public.workshop_enquiries for select
  to authenticated
  using (customer_id = auth.uid());

-- Workshop: read and update enquiries assigned to their shop. A workshop's
-- Supabase user is linked through public.shops.owner_id. Partner portal
-- sessions (ID + password) are not Supabase users, so unclaimed broadcast
-- offers (status = 'New') are also readable so the 15-minute accept flow works
-- across devices. Customer details stay inside the enquiry row.
drop policy if exists "workshop enquiries workshop read" on public.workshop_enquiries;
create policy "workshop enquiries workshop read"
  on public.workshop_enquiries for select
  to authenticated
  using (
    assigned_workshop_id is not null
    and (
      assigned_workshop_id in (
        select s.id::text from public.shops s where s.owner_id = auth.uid()
      )
      or exists (select 1 from public.partners p where p.id = workshop_enquiries.assigned_workshop_id)
    )
    or (assigned_workshop_id is null and status = 'New')
  );

drop policy if exists "workshop enquiries workshop update" on public.workshop_enquiries;
create policy "workshop enquiries workshop update"
  on public.workshop_enquiries for update
  to authenticated
  using (
    assigned_workshop_id is not null
    and (
      assigned_workshop_id in (
        select s.id::text from public.shops s where s.owner_id = auth.uid()
      )
      or exists (select 1 from public.partners p where p.id = workshop_enquiries.assigned_workshop_id)
    )
    or (assigned_workshop_id is null and status = 'New')
  )
  with check (true);

-- Staff / admin: read and update everything.
drop policy if exists "workshop enquiries staff read" on public.workshop_enquiries;
create policy "workshop enquiries staff read"
  on public.workshop_enquiries for select
  to authenticated
  using (public.is_staff());

drop policy if exists "workshop enquiries staff update" on public.workshop_enquiries;
create policy "workshop enquiries staff update"
  on public.workshop_enquiries for update
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

grant select, insert, update on public.workshop_enquiries to authenticated;

notify pgrst, 'reload schema';
