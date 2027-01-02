-- Motor Wallah — Storage buckets used by uploads (verify / create)
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Buckets used by the app:
--   job-proofs      workshop before/after job proof photos and clips
--   vehicle-videos  sell / listing walkaround videos
--   finance-docs    customer finance documents
--   stories         community story photos and clips (the app uses 'stories-media';
--                   'stories' is kept as a verified mirror bucket)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('job-proofs', 'job-proofs', false, 20971520,
   array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/webm', 'video/quicktime']),
  ('vehicle-videos', 'vehicle-videos', true, 52428800,
   array['video/mp4', 'video/webm', 'video/quicktime']),
  ('finance-docs', 'finance-docs', false, 5242880,
   array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('stories', 'stories', true, 26214400,
   array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime']),
  ('stories-media', 'stories-media', true, 26214400,
   array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public read for the public buckets only. finance-docs and job-proofs are
-- private and are opened through 1-hour signed URLs (security-rls-fix.sql).
drop policy if exists "mw buckets public read" on storage.objects;
create policy "mw buckets public read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id in ('vehicle-videos', 'stories', 'stories-media'));

drop policy if exists "mw private buckets signed read" on storage.objects;
create policy "mw private buckets signed read"
  on storage.objects for select
  to authenticated
  using (bucket_id in ('finance-docs', 'job-proofs'));

-- Signed-in browsers (customers, partners, staff) may upload to these buckets.
drop policy if exists "mw buckets authenticated upload" on storage.objects;
create policy "mw buckets authenticated upload"
  on storage.objects for insert
  to authenticated
  with check (bucket_id in ('job-proofs', 'vehicle-videos', 'finance-docs', 'stories', 'stories-media'));

drop policy if exists "mw buckets authenticated update" on storage.objects;
create policy "mw buckets authenticated update"
  on storage.objects for update
  to authenticated
  using (bucket_id in ('job-proofs', 'vehicle-videos', 'finance-docs', 'stories', 'stories-media'))
  with check (bucket_id in ('job-proofs', 'vehicle-videos', 'finance-docs', 'stories', 'stories-media'));

drop policy if exists "mw buckets staff delete" on storage.objects;
create policy "mw buckets staff delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('job-proofs', 'vehicle-videos', 'finance-docs', 'stories', 'stories-media')
    and public.is_staff()
  );

-- Verify what exists.
select id, public, file_size_limit
from storage.buckets
where id in ('job-proofs', 'vehicle-videos', 'finance-docs', 'stories', 'stories-media')
order by id;
