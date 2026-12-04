-- ---------------------------------------------------------------------------
-- Customer vehicle listings ("Sell Vehicle" wizard) → Master Admin → Vehicle
-- Approvals.
--
-- Run this once in the Supabase SQL editor, AFTER supabase/admin-features.sql
-- (which creates public.vehicle_approvals and its policies). Safe to re-run.
--
-- A customer listing is a normal vehicle_approvals row with
-- seller_type = 'customer' and status = 'Pending', so it waits in the same
-- approval queue as a dealer submission and goes live on BUY only after an
-- admin approves it.
-- ---------------------------------------------------------------------------

alter table public.vehicle_approvals
  add column if not exists transmission text not null default '';

alter table public.vehicle_approvals
  add column if not exists contact_mobile text not null default '';

alter table public.vehicle_approvals
  add column if not exists seller_type text not null default 'dealer';

create index if not exists vehicle_approvals_seller_type_idx
  on public.vehicle_approvals (seller_type, status, created_at desc);

-- The insert policy from admin-features.sql already allows anonymous customers
-- to submit rows, as long as they arrive as Pending. Nothing else to change.

-- ---------------------------------------------------------------------------
-- Storage bucket for listing photos (up to 5 per vehicle, 6 MB each)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vehicle-photos',
  'vehicle-photos',
  true,
  6291456,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public             = true,
      file_size_limit    = 6291456,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "vehicle photos public read" on storage.objects;
create policy "vehicle photos public read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'vehicle-photos');

-- Customers upload before they have a staff account, so anonymous inserts are
-- allowed — but only into this one bucket, with the bucket's MIME/size limits.
drop policy if exists "vehicle photos customer upload" on storage.objects;
create policy "vehicle photos customer upload" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'vehicle-photos');
