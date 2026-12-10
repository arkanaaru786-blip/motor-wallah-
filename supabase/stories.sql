-- Motor Wallah Stories (community uploads).
--
-- Run this once in the Supabase SQL editor. The app works without it: every
-- story is also kept in the app_records collection mw_stories_v1, which is what
-- the public page and the admin moderation tab read. This table is the
-- structured copy for reporting and for the media name/type/size.
--
-- Visitors are anonymous Supabase users, so the public policy is INSERT ONLY.
-- There is deliberately no public SELECT: a story must not appear on the site
-- until an admin approves it.

create table if not exists public.stories (
  id text primary key,
  name text,
  mobile text,
  caption text,
  media_kind text not null check (media_kind in ('photo', 'video')),
  media_name text,
  media_type text,
  media_size integer,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists stories_status_created_idx
  on public.stories (status, created_at desc);

alter table public.stories enable row level security;

drop policy if exists "stories insert by anyone" on public.stories;
create policy "stories insert by anyone"
  on public.stories for insert
  to anon, authenticated
  with check (true);

-- Staff read and update the moderation queue through the staff session.
drop policy if exists "stories staff read" on public.stories;
create policy "stories staff read"
  on public.stories for select
  to authenticated
  using (true);

drop policy if exists "stories staff update" on public.stories;
create policy "stories staff update"
  on public.stories for update
  to authenticated
  using (true)
  with check (true);
