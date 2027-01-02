-- ---------------------------------------------------------------------------
-- Motor Wallah — High / Medium security fixes (RLS + private storage)
--
-- Run once in Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
-- Run after supabase/schema.sql, supabase/orders-helpdesk.sql,
-- supabase/workshop-services.sql, supabase/exchange-offers.sql,
-- supabase/finance-leads.sql, supabase/stories.sql, supabase/payouts-service.sql
-- and supabase/job-proofs.sql.
--
-- What this file fixes
--   1. workshop_services      owner-only writes (shops.owner_id), approved reads
--   2. exchange_requests      owner / staff / dealer reads, owner / staff updates
--   3. exchange_offers        offer creator + request owner + staff
--   4. finance_applications   applicant (owner_id) + staff only
--   5. stories                staff policies use is_staff() / is_staff_admin()
--   6. payouts                Service insert is staff / service role only
--   7. storage                finance-docs and job-proofs become private;
--                             links are created as 1-hour signed URLs
-- ---------------------------------------------------------------------------

-- Role helpers (idempotent; same definitions as role-enforcement.sql).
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

-- True when the signed-in user owns the given workshop shop row.
create or replace function public.owns_workshop(p_workshop_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.shops s
    where s.id::text = p_workshop_id
      and s.owner_id = auth.uid()
  );
$$;
grant execute on function public.owns_workshop(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 1. workshop_services
--    Customers read approved rows only. A workshop owner (shops.owner_id) or
--    staff may read/insert/update/delete their own rows. Staff can review all.
-- ---------------------------------------------------------------------------
alter table public.workshop_services enable row level security;

do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'workshop_services'
  loop
    execute format('drop policy %I on public.workshop_services', p.policyname);
  end loop;
end $$;

create policy "workshop_services approved read"
  on public.workshop_services for select
  to anon, authenticated
  using (status = 'approved');

create policy "workshop_services owner read"
  on public.workshop_services for select
  to authenticated
  using (public.owns_workshop(workshop_id) or public.is_staff());

create policy "workshop_services owner insert"
  on public.workshop_services for insert
  to authenticated
  with check (public.owns_workshop(workshop_id) or public.is_staff());

create policy "workshop_services owner update"
  on public.workshop_services for update
  to authenticated
  using (public.owns_workshop(workshop_id) or public.is_staff())
  with check (public.owns_workshop(workshop_id) or public.is_staff());

create policy "workshop_services owner delete"
  on public.workshop_services for delete
  to authenticated
  using (public.owns_workshop(workshop_id) or public.is_staff());

revoke all on public.workshop_services from anon;
grant select on public.workshop_services to anon, authenticated;
grant insert, update, delete on public.workshop_services to authenticated;

-- ---------------------------------------------------------------------------
-- 2. exchange_requests
--    owner_id = the visitor session that created the request.
--    Reads: owner, staff, or an active dealer linked to a Supabase user
--    (public.dealers.user_id = auth.uid()). Open requests are visible to
--    linked dealers so they can make an offer; an assigned dealer sees the row
--    too. Updates: owner or staff.
-- ---------------------------------------------------------------------------
alter table public.exchange_requests
  add column if not exists owner_id uuid default auth.uid() references auth.users (id) on delete set null;
alter table public.exchange_requests
  add column if not exists assigned_dealer_id text not null default '';

create index if not exists exchange_requests_owner_idx on public.exchange_requests (owner_id);

alter table public.exchange_requests enable row level security;

do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'exchange_requests'
  loop
    execute format('drop policy %I on public.exchange_requests', p.policyname);
  end loop;
end $$;

create policy "exchange requests insert own"
  on public.exchange_requests for insert
  to authenticated
  with check (
    owner_id = auth.uid()
    and length(btrim(name)) between 2 and 120
    and length(btrim(mobile)) between 8 and 20
  );

create policy "exchange requests owner staff read"
  on public.exchange_requests for select
  to authenticated
  using (
    owner_id = auth.uid()
    or public.is_staff()
    or exists (
      select 1 from public.dealers d
      where d.user_id = auth.uid()
        and d.status = 'Active'
        and (status = 'Open' or assigned_dealer_id = d.id)
    )
  );

create policy "exchange requests owner staff update"
  on public.exchange_requests for update
  to authenticated
  using (
    owner_id = auth.uid()
    or public.is_staff()
    or exists (
      select 1 from public.dealers d
      where d.user_id = auth.uid()
        and d.status = 'Active'
        and assigned_dealer_id = d.id
    )
  )
  with check (
    owner_id = auth.uid()
    or public.is_staff()
    or exists (
      select 1 from public.dealers d
      where d.user_id = auth.uid()
        and d.status = 'Active'
        and assigned_dealer_id = d.id
    )
  );

revoke all on public.exchange_requests from anon;
grant select, insert, update on public.exchange_requests to authenticated;

-- ---------------------------------------------------------------------------
-- 3. exchange_offers
--    owner_id = the browser session that created the offer. Select/update is
--    limited to the offer creator, the request owner and staff.
-- ---------------------------------------------------------------------------
alter table public.exchange_offers
  add column if not exists owner_id uuid default auth.uid() references auth.users (id) on delete set null;

create index if not exists exchange_offers_owner_idx on public.exchange_offers (owner_id);

alter table public.exchange_offers enable row level security;

do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'exchange_offers'
  loop
    execute format('drop policy %I on public.exchange_offers', p.policyname);
  end loop;
end $$;

create policy "exchange offers insert own"
  on public.exchange_offers for insert
  to authenticated
  with check (
    owner_id = auth.uid()
    and price > 0
    and length(btrim(dealer_id)) between 1 and 80
  );

create policy "exchange offers creator request owner staff read"
  on public.exchange_offers for select
  to authenticated
  using (
    owner_id = auth.uid()
    or public.is_staff()
    or exists (
      select 1 from public.exchange_requests r
      where r.id = exchange_offers.request_id
        and r.owner_id = auth.uid()
    )
  );

create policy "exchange offers creator request owner staff update"
  on public.exchange_offers for update
  to authenticated
  using (
    owner_id = auth.uid()
    or public.is_staff()
    or exists (
      select 1 from public.exchange_requests r
      where r.id = exchange_offers.request_id
        and r.owner_id = auth.uid()
    )
  )
  with check (
    owner_id = auth.uid()
    or public.is_staff()
    or exists (
      select 1 from public.exchange_requests r
      where r.id = exchange_offers.request_id
        and r.owner_id = auth.uid()
    )
  );

revoke all on public.exchange_offers from anon;
grant select, insert, update on public.exchange_offers to authenticated;

-- ---------------------------------------------------------------------------
-- 4. finance_applications
--    owner_id = the applicant's browser session. Select is limited to the
--    applicant (owner_id = auth.uid()) and staff (is_staff()). Insert is the
--    applicant's own Submitted row; updates are staff-only. anon has no grant.
-- ---------------------------------------------------------------------------
alter table public.finance_applications
  add column if not exists owner_id uuid default auth.uid() references auth.users (id) on delete set null;

create index if not exists finance_applications_owner_idx on public.finance_applications (owner_id);

alter table public.finance_applications enable row level security;

do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'finance_applications'
  loop
    execute format('drop policy %I on public.finance_applications', p.policyname);
  end loop;
end $$;

create policy "finance applications applicant insert"
  on public.finance_applications for insert
  to authenticated
  with check (owner_id = auth.uid() and status = 'Submitted');

create policy "finance applications applicant staff read"
  on public.finance_applications for select
  to authenticated
  using (owner_id = auth.uid() or public.is_staff());

create policy "finance applications staff update"
  on public.finance_applications for update
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

revoke all on public.finance_applications from anon;
grant select, insert, update on public.finance_applications to authenticated;

-- ---------------------------------------------------------------------------
-- 5. stories
--    Staff read through is_staff(); only admin / super_admin update or delete.
-- ---------------------------------------------------------------------------
alter table public.stories enable row level security;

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

-- ---------------------------------------------------------------------------
-- 6. payouts
--    Service commission rows may only be inserted by staff or the service
--    role (server). Admin / super_admin manage the rest.
-- ---------------------------------------------------------------------------
alter table public.payouts enable row level security;

drop policy if exists payouts_staff_only on public.payouts;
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

drop policy if exists "payouts service insert" on public.payouts;
create policy "payouts service insert"
  on public.payouts for insert
  to authenticated
  with check (
    department = 'Service'
    and status = 'pending'
    and (public.is_staff() or auth.role() = 'service_role')
  );

-- ---------------------------------------------------------------------------
-- 7. Storage: finance-docs and job-proofs become private (signed URLs only)
-- ---------------------------------------------------------------------------
update storage.buckets
   set public = false
 where id in ('finance-docs', 'job-proofs');

-- Remove the old public-read policies that exposed these buckets.
drop policy if exists "mw buckets public read" on storage.objects;
drop policy if exists "finance docs public read" on storage.objects;
drop policy if exists "job proofs public read" on storage.objects;

-- Public buckets keep world-read (listing photos and stories need it).
drop policy if exists "mw public buckets read" on storage.objects;
create policy "mw public buckets read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id in ('vehicle-videos', 'stories', 'stories-media'));

-- Private buckets: signed-in clients may create 1-hour signed links for them.
-- The bucket itself is private, so a bare public URL no longer works.
drop policy if exists "mw private buckets signed read" on storage.objects;
create policy "mw private buckets signed read"
  on storage.objects for select
  to authenticated
  using (bucket_id in ('finance-docs', 'job-proofs'));

-- Uploads: only signed-in sessions (the app signs visitors in anonymously).
drop policy if exists "finance docs customer upload" on storage.objects;
create policy "finance docs customer upload"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'finance-docs');

drop policy if exists "job proofs upload" on storage.objects;
create policy "job proofs upload"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'job-proofs');

-- Self-check: prints what is now in place.
select
  (select public from storage.buckets where id = 'finance-docs') as finance_docs_public,
  (select public from storage.buckets where id = 'job-proofs') as job_proofs_public,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'workshop_services') as workshop_services_policies,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'exchange_requests') as exchange_requests_policies,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'exchange_offers') as exchange_offers_policies,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'finance_applications') as finance_applications_policies;

notify pgrst, 'reload schema';
