-- ---------------------------------------------------------------------------
-- Vehicle walkaround videos + AI video summary (Buy listings).
--
-- Run this once in the Supabase SQL editor, AFTER supabase/admin-features.sql
-- and supabase/sell-listings.sql. Safe to re-run.
--
-- Adds the video columns to public.vehicle_approvals, creates the public
-- `vehicle-videos` Storage bucket (60 s / 50 MB clips) and adds one RPC so a
-- dealer can add or replace the video of their own listing from the portal.
-- ---------------------------------------------------------------------------

alter table public.vehicle_approvals
  add column if not exists video_url text not null default '';

alter table public.vehicle_approvals
  add column if not exists video_summary text not null default '';

alter table public.vehicle_approvals
  add column if not exists video_highlights jsonb not null default '[]'::jsonb;

alter table public.vehicle_approvals
  add column if not exists video_ai_status text not null default '';

alter table public.vehicle_approvals
  add column if not exists video_verified boolean not null default false;

-- ---------------------------------------------------------------------------
-- Storage bucket for uploaded walkaround videos (one clip per listing)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vehicle-videos',
  'vehicle-videos',
  true,
  52428800,
  array['video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update
  set public             = true,
      file_size_limit    = 52428800,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "vehicle videos public read" on storage.objects;
create policy "vehicle videos public read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'vehicle-videos');

-- Sellers and dealers upload before they have a staff account, so anonymous
-- inserts are allowed into this one bucket only (the size and MIME limits are
-- enforced by the bucket itself and again in the app).
drop policy if exists "vehicle videos customer upload" on storage.objects;
create policy "vehicle videos customer upload" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'vehicle-videos');

-- ---------------------------------------------------------------------------
-- Dealer portal: add or replace the video on the dealer's own listing.
-- Matches the row by id + dealer_id, or (for listings created before video
-- ids were stored) by dealer_id + vehicle_name. Only the video columns are
-- touched; status is left as it is and admin video verification is reset.
-- ---------------------------------------------------------------------------
create or replace function public.set_vehicle_video(
  p_dealer_id     text,
  p_video_url     text,
  p_vehicle_name  text default '',
  p_id            uuid default null,
  p_summary       text default '',
  p_highlights    jsonb default '[]'::jsonb,
  p_ai_status     text default 'done'
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_dealer_id is null or char_length(btrim(p_dealer_id)) not between 1 and 80 then
    return false;
  end if;

  update public.vehicle_approvals
     set video_url        = coalesce(p_video_url, ''),
         video_summary    = coalesce(p_summary, ''),
         video_highlights = coalesce(p_highlights, '[]'::jsonb),
         video_ai_status  = coalesce(p_ai_status, ''),
         video_verified   = false
   where dealer_id = p_dealer_id
     and (
       (p_id is not null and id = p_id)
       or (p_id is null and p_vehicle_name <> '' and vehicle_name = p_vehicle_name)
     );

  return found;
end;
$$;

revoke all on function public.set_vehicle_video(text, text, text, uuid, text, jsonb, text) from public;
grant execute on function public.set_vehicle_video(text, text, text, uuid, text, jsonb, text) to anon, authenticated;
