-- Motor Wallah — Upload MIME allow-list (KHULA fix 3)
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- The server /api/upload-check inspects the first bytes (magic bytes) of every
-- upload before the browser sends it to Storage. This migration adds the second
-- layer: each bucket only accepts the listed MIME types, so SVG, HTML, scripts
-- and renamed files cannot be stored even if the client check is bypassed.

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'parts';

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']
where id = 'banners';

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4']
where id = 'stories-media';

update storage.buckets
set allowed_mime_types = array['video/mp4']
where id in ('vehicle-videos');

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'vehicle-photos';

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
where id in ('finance-docs', 'job-proofs');

-- A broader safety net: write policies for public media buckets only allow
-- raster images, MP4 and PDF. No SVG, HTML or JavaScript.
do $$
declare
  b text;
  p record;
begin
  foreach b in array array['stories-media', 'vehicle-videos', 'vehicle-photos', 'finance-docs', 'job-proofs']
  loop
    if not exists (select 1 from storage.buckets where id = b) then
      continue;
    end if;
    for p in
      select policyname from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and cmd in ('INSERT', 'UPDATE', 'ALL')
        and qual like '%' || b || '%'
    loop
      execute format('drop policy %I on storage.objects', p.policyname);
    end loop;
  end loop;
end $$;

-- Recreate the customer upload policies with an explicit MIME allow-list.
drop policy if exists "stories media customer upload" on storage.objects;
create policy "stories media customer upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'stories-media'
    and lower(coalesce(metadata->>'mimetype', '')) in (
      'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4'
    )
  );

drop policy if exists "vehicle videos customer upload" on storage.objects;
create policy "vehicle videos customer upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'vehicle-videos'
    and lower(coalesce(metadata->>'mimetype', '')) = 'video/mp4'
  );

drop policy if exists "vehicle photos customer upload" on storage.objects;
create policy "vehicle photos customer upload" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'vehicle-photos'
    and lower(coalesce(metadata->>'mimetype', '')) in ('image/jpeg', 'image/png', 'image/webp')
  );

drop policy if exists "finance docs customer upload" on storage.objects;
create policy "finance docs customer upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'finance-docs'
    and lower(coalesce(metadata->>'mimetype', '')) in (
      'image/jpeg', 'image/png', 'image/webp', 'application/pdf'
    )
  );

drop policy if exists "job proofs upload" on storage.objects;
create policy "job proofs upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('job-proofs', 'workshop-media')
    and lower(coalesce(metadata->>'mimetype', '')) in (
      'image/jpeg', 'image/png', 'image/webp', 'application/pdf'
    )
  );

select id, name, allowed_mime_types
from storage.buckets
where id in ('parts', 'banners', 'stories-media', 'vehicle-videos', 'vehicle-photos', 'finance-docs', 'job-proofs')
order by id;
