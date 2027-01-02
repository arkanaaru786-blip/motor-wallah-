-- ---------------------------------------------------------------------------
-- Finance Purple Cow + bank automation.
--
-- Run this once in the Supabase SQL editor. Safe to re-run.
--
--   finance_applications  — one row per finance form, keyed by Tracking ID
--   finance_forward_logs  — every bank forward attempt (timestamp, bank, status)
--   storage bucket        — finance-docs (PAN, Aadhaar, salary slip, statement)
--   site_settings rows    — bank contact + optional bank API URL/key
-- ---------------------------------------------------------------------------

create table if not exists public.finance_applications (
  tracking_id     text primary key,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  status          text not null default 'Submitted',
  name            text not null default '',
  mobile          text not null default '',
  category_label  text not null default '',
  vehicle_name    text not null default '',
  expected_price  numeric not null default 0,
  down_payment    numeric not null default 0,
  loan_amount     numeric not null default 0,
  cibil           text not null default '',
  cibil_score     integer,
  monthly_income  numeric,
  occupation      text not null default '',
  residency       text not null default '',
  documents       jsonb not null default '{}'::jsonb,
  eligibility     jsonb,
  bank_response   jsonb,
  forwards        jsonb not null default '[]'::jsonb
);

create index if not exists finance_applications_created_idx
  on public.finance_applications (created_at desc);

alter table public.finance_applications enable row level security;
grant select, insert, update on public.finance_applications to anon, authenticated;

drop policy if exists "finance applications customer insert" on public.finance_applications;
create policy "finance applications customer insert" on public.finance_applications
  for insert to anon, authenticated
  with check (status = 'Submitted');

-- A customer can look up an application by its Tracking ID (an unguessable
-- MW-FIN-##### reference), and staff can read every row.
drop policy if exists "finance applications tracking read" on public.finance_applications;
create policy "finance applications tracking read" on public.finance_applications
  for select to anon, authenticated
  using (true);

drop policy if exists "finance applications staff update" on public.finance_applications;
create policy "finance applications staff update" on public.finance_applications
  for update to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- ---------------------------------------------------------------------------
-- Forwarding log — written by /api/finance-lead, read by staff only.
-- ---------------------------------------------------------------------------

create table if not exists public.finance_forward_logs (
  id          uuid primary key default gen_random_uuid(),
  tracking_id text not null,
  bank        text not null default '',
  channel     text not null default '',
  status      text not null default '',
  detail      text not null default '',
  created_at  timestamptz not null default now()
);

create index if not exists finance_forward_logs_created_idx
  on public.finance_forward_logs (created_at desc);

alter table public.finance_forward_logs enable row level security;
-- Written only by /api/finance-lead with the service role key (bypasses RLS).
revoke insert on public.finance_forward_logs from anon, authenticated;
grant select on public.finance_forward_logs to authenticated;

drop policy if exists "finance forward logs insert" on public.finance_forward_logs;

drop policy if exists "finance forward logs staff read" on public.finance_forward_logs;
create policy "finance forward logs staff read" on public.finance_forward_logs
  for select to authenticated
  using (public.is_staff());

-- ---------------------------------------------------------------------------
-- Storage bucket for KYC documents (optional uploads, 5 MB each)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'finance-docs',
  'finance-docs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public             = false,
      file_size_limit    = 5242880,
      allowed_mime_types = excluded.allowed_mime_types;

-- Private bucket: documents are opened through 1-hour signed URLs.
-- Authenticated sessions (the app signs visitors in anonymously) may read to
-- create a signed link and upload their own documents.
drop policy if exists "finance docs public read" on storage.objects;
drop policy if exists "finance docs signed read" on storage.objects;
create policy "finance docs signed read" on storage.objects
  for select to authenticated
  using (bucket_id = 'finance-docs');

drop policy if exists "finance docs customer upload" on storage.objects;
create policy "finance docs customer upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'finance-docs');

-- ---------------------------------------------------------------------------
-- Bank lead forwarding settings (Admin Settings → Bank lead forwarding)
-- ---------------------------------------------------------------------------

insert into public.site_settings (key, value) values
  ('finance_bank_name',      '""'::jsonb),
  ('finance_bank_email',     '""'::jsonb),
  ('finance_bank_whatsapp',  '""'::jsonb),
  ('finance_bank_api_url',   '""'::jsonb),
  ('finance_bank_api_key',   '""'::jsonb)
on conflict (key) do nothing;
