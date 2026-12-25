-- Motor Wallah — Employee directory as a real, shared table
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- The Employee Directory (EmployeeDirectory.tsx, /employee login) used to live
-- in the per-browser `app_records` collection `mw_admin_employees_v2`, so an
-- employee added by an admin on one device could not sign in on another. Every
-- employee is now a row in `public.employees`.
--
-- Note: this is separate from `public.staff`, which is the Supabase-auth
-- allow-list used by `is_staff()` for the Master Control Room.
--
-- Security model:
--   * name, department, category, role, status, email and mobile are readable
--     so the directory and the employee sign-in lookup work from any device;
--   * `credential` (salted PBKDF2 hash) is never selectable directly;
--   * sign-in fetches one employee's credential through the SECURITY DEFINER
--     function `employee_signin(email)`;
--   * only staff (`is_staff()`) create, edit or delete employees.

create table if not exists public.employees (
  id            text primary key,
  name          text not null,
  email         text not null unique,
  mobile        text not null default '',
  department    text not null
                check (department in ('Sales', 'Service', 'Parts', 'Finance', 'Insurance', 'Operations', 'IT')),
  category      text,
  role          text not null
                check (role in ('super_admin', 'manager', 'executive', 'read_only')),
  status        text not null default 'Active'
                check (status in ('Active', 'Disabled')),
  credential    jsonb,
  created_at    timestamptz not null default now(),
  last_login_at timestamptz,
  updated_at    timestamptz not null default now()
);

create index if not exists employees_department_idx on public.employees (department, status);
create index if not exists employees_email_idx on public.employees (lower(email));

alter table public.employees enable row level security;

-- Directory profile columns are readable by signed-in browsers (the employee
-- login screen and the admin directory need them). credential is excluded by
-- the column grants below.
drop policy if exists "employees read profiles" on public.employees;
create policy "employees read profiles"
  on public.employees for select
  to authenticated, anon
  using (true);

drop policy if exists "employees staff write" on public.employees;
create policy "employees staff write"
  on public.employees for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

revoke all on public.employees from anon, authenticated;
grant select (
  id, name, email, mobile, department, category, role, status,
  created_at, last_login_at
) on public.employees to anon, authenticated;
grant insert, update, delete on public.employees to authenticated;

-- Sign-in lookup: one employee row with its credential, by email.
drop function if exists public.employee_signin(text);
create or replace function public.employee_signin(p_email text)
returns table (
  id            text,
  name          text,
  email         text,
  mobile        text,
  department    text,
  category      text,
  role          text,
  status        text,
  credential    jsonb,
  last_login_at timestamptz,
  created_at    timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select e.id, e.name, e.email, e.mobile, e.department, e.category,
         e.role, e.status, e.credential, e.last_login_at, e.created_at
  from public.employees e
  where lower(e.email) = lower(trim(coalesce(p_email, '')))
  limit 1;
$$;

-- Only authenticated callers (including anonymous-auth visitor sessions) may
-- fetch a credential hash. The anon role has no session, so it is revoked.
revoke execute on function public.employee_signin(text) from public, anon;
grant execute on function public.employee_signin(text) to authenticated;

-- Stamp the last successful sign-in.
drop function if exists public.employee_touch_login(text);
create or replace function public.employee_touch_login(p_id text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.employees
     set last_login_at = now(), updated_at = now()
   where id = p_id;
$$;

grant execute on function public.employee_touch_login(text) to anon, authenticated;

notify pgrst, 'reload schema';
