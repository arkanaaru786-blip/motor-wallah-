-- ---------------------------------------------------------------------------
-- Job Card media: before/after photos, repair videos and review photos
--
-- Photos and videos are uploaded to this bucket and only the public URL is
-- saved in the record, so the database stays small. Run this file once in the
-- Supabase SQL editor (Dashboard -> SQL Editor -> New query -> Run). It is safe
-- to run again: the bucket is updated in place and the policies are recreated.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'job-proofs',
  'job-proofs',
  false,
  20971520,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif',
    'video/mp4',
    'video/webm',
    'video/quicktime'
  ]
)
on conflict (id) do update
  set public             = false,
      file_size_limit    = 20971520,
      allowed_mime_types = excluded.allowed_mime_types;

-- Private bucket: proof photos can show number plates and addresses, so
-- links are 1-hour signed URLs created by a signed-in session.
drop policy if exists "job proofs public read" on storage.objects;
drop policy if exists "job proofs signed read" on storage.objects;
create policy "job proofs signed read" on storage.objects
  for select to authenticated
  using (bucket_id = 'job-proofs');

-- Workshops and customers upload from a signed-in (anonymous) session.
drop policy if exists "job proofs upload" on storage.objects;
create policy "job proofs upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'job-proofs');

-- Self-test: run this file, then check that the next line says OK.
select case
  when exists (select 1 from storage.buckets where id = 'job-proofs') then 'OK: job-proofs bucket ready'
  else 'FAILED: job-proofs bucket was not created'
end as self_test;
