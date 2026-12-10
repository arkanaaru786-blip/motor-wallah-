-- ---------------------------------------------------------------------------
-- AI Mechanic diagnoses (photo / video / audio mock diagnosis).
--
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- The app already saves every diagnosis in the `app_records` collection
-- `mw_ai_diagnoses_v1`, which is what the Master Tracker panel reads. This
-- table is the structured copy for reporting and future model training.
--
-- Reading: there is deliberately NO select policy. Visitors are signed in
-- anonymously, so a "to authenticated using (true)" policy would expose every
-- customer's repair, registration number and mobile to any visitor. Staff read
-- the diagnosis through the app replica; an export must use the service role
-- key on the server.
-- ---------------------------------------------------------------------------

create table if not exists public.ai_diagnoses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  vehicle_type text not null default '',
  brand text not null default '',
  model text not null default '',
  issue text not null default '',
  media jsonb not null default '[]'::jsonb,
  detected_issue text not null default '',
  cost_low integer not null default 0,
  cost_high integer not null default 0,
  workshop_level integer not null default 1,
  required_skill text not null default '',
  customer_name text,
  customer_mobile text
);

create index if not exists ai_diagnoses_created_at_idx
  on public.ai_diagnoses (created_at desc);

alter table public.ai_diagnoses enable row level security;

-- A visitor may add a diagnosis, never change or read one.
drop policy if exists "ai diagnoses customer insert" on public.ai_diagnoses;
create policy "ai diagnoses customer insert" on public.ai_diagnoses
  for insert to anon, authenticated
  with check (true);
