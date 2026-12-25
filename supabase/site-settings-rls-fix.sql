-- ---------------------------------------------------------------------------
-- site_settings RLS fix
--
-- Problem: `site_settings` was readable by every visitor (`using (true)`), so
-- anyone could read private staff keys such as `finance_bank_api_key`.
--
-- Fix:
--   1. The table is now readable and writable by staff only (`is_staff()`).
--   2. Public settings (support phone, WhatsApp line, email and the workshop
--      pickup policy) are exposed through the allow-listed view
--      `public.site_settings_public`.
--
-- The view is owned by the database owner, so it can read the locked table and
-- returns only the keys listed below. Any new private key is staff-only by
-- default — it is never added to the view unless it is listed here.
--
-- Safe to run more than once. Run it in the Supabase SQL editor.
-- ---------------------------------------------------------------------------

-- 1. Public view with an explicit allow-list of non-sensitive keys.
create or replace view public.site_settings_public
with (security_barrier = true)
as
select key, value, updated_at
from public.site_settings
where key in (
  'phone_display',
  'phone_href',
  'whatsapp_base',
  'support_email',
  'workshop_pickup_hours',
  'workshop_pickup_grace_hours',
  'workshop_penalty_per_day',
  'workshop_reminder_months'
);

revoke all on public.site_settings_public from public;
grant select on public.site_settings_public to anon, authenticated;

-- 2. Lock the table itself to staff only.
alter table public.site_settings enable row level security;

drop policy if exists "site_settings public read" on public.site_settings;

drop policy if exists "site_settings staff read" on public.site_settings;
create policy "site_settings staff read" on public.site_settings
  for select to authenticated
  using (public.is_staff());

drop policy if exists "site_settings staff write" on public.site_settings;
create policy "site_settings staff write" on public.site_settings
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

revoke all on public.site_settings from anon;
revoke all on public.site_settings from authenticated;
grant select, insert, update, delete on public.site_settings to authenticated;

-- 3. Checks (run after applying).
--    As anon: table read must return 0 rows or be denied; view returns only
--    the public keys; finance_bank_api_key must never appear in the view.
--
--   select key from public.site_settings_public order by key;
--   select key from public.site_settings;   -- as anon: empty / denied
