-- Motor Wallah — Partner accounts (workshop / parts / decor) as a real table
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Partner accounts used to be stored only in the per-browser `app_records`
-- collection `mw_partners_v1`, so a partner created by an admin was invisible
-- on another device and could not sign in there. Every account is now a row in
-- `public.partners`.
--
-- Security model (same as public.dealers in supabase/dealers-table.sql):
--   * profile columns are readable so the login pages can list accounts;
--   * `credential` (the salted PBKDF2 hash) is never selectable by visitors;
--   * sign-in fetches one account's credential through the SECURITY DEFINER
--     function `partner_credential()` and verifies the password in the browser;
--   * only staff (`is_staff()`) create, edit or delete partner accounts.

create table if not exists public.partners (
  id                   text primary key,
  type                 text not null check (type in ('workshop', 'parts', 'decor')),
  name                 text not null,
  business             text not null default '',
  email                text not null default '',
  mobile               text not null default '',
  city                 text not null default '',
  status               text not null default 'Pending'
                       check (status in ('Active', 'Pending', 'Disabled')),
  credential           jsonb,
  temporary_password   boolean not null default false,
  user_id              uuid default auth.uid() references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  last_login_at        timestamptz,
  updated_at           timestamptz not null default now()
);

create index if not exists partners_type_idx on public.partners (type, status);

-- Workshop partners are also mirrored into shops so workshop-side queries can
-- find them. `partner_ref` links a shop row back to this account id.
alter table public.shops add column if not exists partner_ref text;
create unique index if not exists shops_partner_ref_idx
  on public.shops (partner_ref) where partner_ref is not null;

alter table public.partners enable row level security;

drop policy if exists "partners public read" on public.partners;
create policy "partners public read"
  on public.partners for select
  to anon, authenticated
  using (true);

drop policy if exists "partners staff write" on public.partners;
create policy "partners staff write"
  on public.partners for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- Hide the credential column from public readers.
revoke all on public.partners from anon, authenticated;
grant select (
  id, type, name, business, email, mobile, city, status,
  temporary_password, created_at, last_login_at
) on public.partners to anon, authenticated;
grant insert, update, delete on public.partners to authenticated;

-- Fetch one account's credential for sign-in verification.
drop function if exists public.partner_credential(text);
create or replace function public.partner_credential(p_id text)
returns table (
  id         text,
  type       text,
  status     text,
  credential jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.type, p.status, p.credential
  from public.partners p
  where upper(regexp_replace(p.id, '[^A-Za-z0-9]', '', 'g'))
        = upper(regexp_replace(coalesce(p_id, ''), '[^A-Za-z0-9]', '', 'g'))
  limit 1;
$$;

-- Only authenticated callers (including anonymous-auth visitor sessions) may
-- fetch a credential hash. The anon role has no session, so it is revoked.
revoke execute on function public.partner_credential(text) from public, anon;
grant execute on function public.partner_credential(text) to authenticated;

-- Stamp the last successful sign-in.
drop function if exists public.partner_touch_login(text);
create or replace function public.partner_touch_login(p_id text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.partners
     set last_login_at = now(), updated_at = now()
   where id = p_id;
$$;

grant execute on function public.partner_touch_login(text) to anon, authenticated;

notify pgrst, 'reload schema';
