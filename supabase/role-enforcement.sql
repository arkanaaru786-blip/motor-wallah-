-- Motor Wallah — Server-side role enforcement for Payouts and Stories
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Only staff whose public.staff.role is 'admin' or 'super_admin' can change
-- payout status (including marking a payout paid) or moderate stories.
-- Every staff member can still read through is_staff(); visitors can still
-- submit a story or a Service payout row.

create or replace function public.is_staff_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.staff
    where user_id = auth.uid()
      and lower(role) in ('admin', 'super_admin')
  );
$$;

grant execute on function public.is_staff_admin() to authenticated;

-- Payouts: all staff may read; only admin/super_admin may create, change or delete.
drop policy if exists "payouts_staff_only" on public.payouts;
drop policy if exists "payouts staff all" on public.payouts;
drop policy if exists "payouts staff read" on public.payouts;
create policy "payouts staff read"
  on public.payouts for select
  to authenticated
  using (public.is_staff());

drop policy if exists "payouts admin insert" on public.payouts;
create policy "payouts admin insert"
  on public.payouts for insert
  to authenticated
  with check (public.is_staff_admin());

drop policy if exists "payouts admin update" on public.payouts;
create policy "payouts admin update"
  on public.payouts for update
  to authenticated
  using (public.is_staff_admin())
  with check (public.is_staff_admin());

drop policy if exists "payouts admin delete" on public.payouts;
create policy "payouts admin delete"
  on public.payouts for delete
  to authenticated
  using (public.is_staff_admin());

-- A paid workshop enquiry may still add its Service commission row from a
-- customer or workshop browser, but it starts as pending and cannot be paid.
drop policy if exists "payouts service insert" on public.payouts;
create policy "payouts service insert"
  on public.payouts for insert
  to authenticated
  with check (department = 'Service' and status = 'pending');

-- Stories: all staff may read; only admin/super_admin may approve, reject or delete.
drop policy if exists "stories staff read" on public.stories;
create policy "stories staff read"
  on public.stories for select
  to authenticated
  using (public.is_staff());

drop policy if exists "stories staff update" on public.stories;
create policy "stories staff update"
  on public.stories for update
  to authenticated
  using (public.is_staff_admin())
  with check (public.is_staff_admin());

drop policy if exists "stories staff delete" on public.stories;
create policy "stories staff delete"
  on public.stories for delete
  to authenticated
  using (public.is_staff_admin());

notify pgrst, 'reload schema';
