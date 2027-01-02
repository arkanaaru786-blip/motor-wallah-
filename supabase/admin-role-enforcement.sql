-- Motor Wallah — Server-side admin role enforcement (KHULA fix 2)
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Admin-only tables used to accept writes from any row in public.staff. They
-- now require public.is_staff_admin() (role 'admin' or 'super_admin'). Regular
-- staff can still read through public.is_staff(). The control room also asks the
-- server /api/admin-check before opening /master-admin.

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

-- Rewrite one table's write policies to admin-only.
do $$
declare
  t text;
  p record;
begin
  foreach t in array array[
    'banners', 'parts', 'services_master', 'site_settings', 'dealers',
    'partners', 'employees', 'ad_leads', 'spin_leads'
  ]
  loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    for p in
      select policyname from pg_policies
      where schemaname = 'public' and tablename = t
        and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
    loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.is_staff_admin())',
      t || ' admin insert', t
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.is_staff_admin()) with check (public.is_staff_admin())',
      t || ' admin update', t
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.is_staff_admin())',
      t || ' admin delete', t
    );
  end loop;
end $$;

-- Storage writes for admin-managed media are admin-only too.
drop policy if exists "banners media staff write" on storage.objects;
create policy "banners media staff write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'banners' and public.is_staff_admin());

drop policy if exists "banners media staff update" on storage.objects;
create policy "banners media staff update" on storage.objects
  for update to authenticated
  using (bucket_id = 'banners' and public.is_staff_admin())
  with check (bucket_id = 'banners' and public.is_staff_admin());

drop policy if exists "banners media staff delete" on storage.objects;
create policy "banners media staff delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'banners' and public.is_staff_admin());

drop policy if exists "parts media staff write" on storage.objects;
create policy "parts media staff write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'parts' and public.is_staff_admin());

drop policy if exists "parts media staff delete" on storage.objects;
create policy "parts media staff delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'parts' and public.is_staff_admin());

notify pgrst, 'reload schema';
