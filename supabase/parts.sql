-- Motor Wallah — shop-listed auto parts (new & second-hand)
--
-- Run this once in Supabase → SQL Editor → New query → paste → Run. It is
-- idempotent, so re-running it after an update is safe. Run supabase/schema.sql
-- first: this file uses public.is_staff() and public.touch_updated_at().
--
-- What it creates
--   parts        one row per part a shop has listed for sale, with its photo,
--                brand, price, category and condition (New / Used). The public
--                parts store reads it; the control room writes it.
--   "parts"      public Storage bucket that holds the product photos.
--
-- Who can do what
--   Anyone may read the rows and the photos — the storefront shows them.
--   Only a staff member (a user id present in public.staff) may add, edit,
--   deactivate or delete a part or upload a photo.

create table if not exists public.parts (
  id         uuid        primary key default gen_random_uuid(),
  name       text        not null,
  brand      text        not null default '',
  category   text        not null,
  condition  text        not null default 'New' check (condition in ('New', 'Used')),
  price      integer     not null check (price >= 0),
  mrp        integer     check (mrp is null or mrp >= 0),
  photo_url  text        not null default '',
  shop_name  text        not null default '',
  fits       text        not null default '',
  is_active  boolean     not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists parts_category_idx on public.parts (category, condition);

drop trigger if exists parts_touch on public.parts;
create trigger parts_touch before update on public.parts
  for each row execute function public.touch_updated_at();

alter table public.parts enable row level security;

-- The storefront reads every active row; staff read all of them, including the
-- ones they have switched off.
drop policy if exists "parts public read" on public.parts;
create policy "parts public read" on public.parts
  for select to anon, authenticated
  using (true);

drop policy if exists "parts staff write" on public.parts;
create policy "parts staff write" on public.parts
  for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

grant select on public.parts to anon, authenticated;
grant insert, update, delete on public.parts to authenticated;

-- ---------------------------------------------------------------------------
-- Storage bucket for product photos
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'parts',
  'parts',
  true,
  3145728,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public             = true,
      file_size_limit    = 3145728,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "parts media public read" on storage.objects;
create policy "parts media public read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'parts');

drop policy if exists "parts media staff write" on storage.objects;
create policy "parts media staff write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'parts' and public.is_staff());

drop policy if exists "parts media staff delete" on storage.objects;
create policy "parts media staff delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'parts' and public.is_staff());
