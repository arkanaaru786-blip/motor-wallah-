-- ---------------------------------------------------------------------------
-- Admin reads for the Customers tab and the Master Tracker.
--
-- Both tables are scoped to `owner_id = auth.uid()`, so the panel could only
-- ever see rows written by the admin's own browser. The `* staff read` policies
-- in supabase/schema.sql fix that, but only when the panel is signed in as a
-- staff member AND those policies were actually applied to the project.
--
-- These two functions are the belt-and-braces path: they run as the definer
-- (so row level security does not filter the result) but refuse to answer
-- unless the caller is listed in public.staff. That is the same rule the
-- policies express, without depending on them existing.
--
-- Safe to run more than once.
-- ---------------------------------------------------------------------------

create or replace function public.staff_customers()
returns table (
  id         uuid,
  name       text,
  mobile     text,
  email      text,
  city       text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;

  return query
    select p.id, p.name, p.mobile, p.email, p.city, p.created_at
    from public.profiles p
    order by p.created_at desc
    limit 5000;
end;
$$;

grant execute on function public.staff_customers() to authenticated;

create or replace function public.staff_leads()
returns setof public.leads
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;

  return query
    select l.* from public.leads l
    order by l.created_at desc
    limit 2000;
end;
$$;

grant execute on function public.staff_leads() to authenticated;

-- Keep the policies from supabase/schema.sql in place as well: an ordinary
-- staff SELECT still works if it ever needs to run directly.
drop policy if exists "profiles staff read" on public.profiles;
create policy "profiles staff read" on public.profiles
  for select to authenticated
  using (public.is_staff());

drop policy if exists "leads staff read" on public.leads;
create policy "leads staff read" on public.leads
  for select to authenticated
  using (public.is_staff());

grant select on public.profiles to authenticated;
grant select on public.leads    to authenticated;

notify pgrst, 'reload schema';

-- Self-check: both functions should exist and refuse an anonymous caller.
select proname from pg_proc where proname in ('staff_customers', 'staff_leads') order by proname;
