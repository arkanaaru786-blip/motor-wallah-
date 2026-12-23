-- Workshop attraction features (auto location, nearby map, live status,
-- pickup assignment, voice/photo enquiry, service reminders, trust score).
-- Safe to run more than once.

-- Workshop map point. Only the workshop itself can change it
-- (Workshop Portal → Profile → Location → "Use my current location").
alter table public.shops add column if not exists lat double precision;
alter table public.shops add column if not exists lng double precision;

-- Admin-configurable auto service reminder timing (default 6 months).
insert into public.site_settings (key, value, updated_at)
values ('workshop_reminder_months', '6', now())
on conflict (key) do nothing;

-- Optional reporting table for completed-service reminder history. The app
-- keeps its own replicated record (mw_service_reminders_v1); this table is
-- only for reporting / future SMS gateway integration.
create table if not exists public.service_reminders (
  id text primary key,
  mobile text not null,
  customer_name text not null default '',
  vehicle_number text not null default '',
  vehicle text not null default '',
  service_type text not null default '',
  partner_id text,
  workshop_name text,
  last_service_at timestamptz not null,
  due_at timestamptz not null,
  reminder_sent_at timestamptz,
  reminder_channel text,
  created_at timestamptz not null default now()
);
