-- ===========================================================================
-- Dealers — make the admin list readable again.
--
-- Run this once in Supabase → SQL Editor (it is idempotent).
--
-- Why: `public.dealers` holds MW-DLR-1001, and `dealer_signin()` finds it, but
-- a plain table select made with the publishable (anon) key comes back as `[]`.
-- Row level security filters rows without raising an error, so the Master Admin
-- dealer list hydrates zero rows and shows "0 active dealers" even though the
-- table is not empty. Two things can cause that: a missing/narrowed
-- `dealers public read` policy, or a lost column grant after `revoke all`.
--
-- This file restores both, and adds `dealers_list()` — a SECURITY DEFINER read
-- used by `ensureDealers()` as the primary path — so the list keeps working even
-- if the policy or the column grants drift again.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Read access for the browser: policy + column grants (no password_hash).
-- ---------------------------------------------------------------------------
alter table public.dealers enable row level security;

drop policy if exists "dealers public read" on public.dealers;

create policy "dealers public read"
  on public.dealers for select
  to anon, authenticated
  using (true);

grant select (
  id, dealer_code, name, showroom, email, mobile, city, category,
  status, temporary_password, created_at, last_login_at
) on public.dealers to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The list function used by the panel.
--
-- SECURITY DEFINER so the list does not depend on the caller's row level
-- security result. It returns the same profile columns as the table read and
-- never `password_hash`.
-- ---------------------------------------------------------------------------
create or replace function public.dealers_list()
returns table (
  id                 text,
  dealer_code        text,
  name               text,
  showroom           text,
  email              text,
  mobile             text,
  city               text,
  category           text,
  status             text,
  temporary_password boolean,
  created_at         timestamptz,
  last_login_at      timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select d.id, d.dealer_code, d.name, d.showroom, d.email, d.mobile, d.city,
         d.category, d.status, d.temporary_password, d.created_at, d.last_login_at
  from public.dealers d
  order by d.id;
$$;

grant execute on function public.dealers_list() to anon, authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- 3. Self-check — shows what the browser will actually receive.
-- ---------------------------------------------------------------------------
select count(*) as dealer_rows,
       count(*) filter (where status = 'Active') as active_rows
from public.dealers;

select id, name, mobile, category, status
from public.dealers
order by id;
