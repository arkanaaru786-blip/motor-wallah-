-- Motor Wallah — Stories as a real, shared table
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Stories used to live in the per-browser `app_records` collection
-- `mw_stories_v1`, so a story uploaded on one phone was invisible to the
-- moderation tab on another device. `stories` (supabase/stories.sql) is now the
-- source of truth: visitors insert their own story, everyone reads approved
-- stories, and staff read and update the whole moderation queue.

alter table public.stories
  add column if not exists user_id uuid default auth.uid() references auth.users (id) on delete set null;
alter table public.stories add column if not exists media_url text;
alter table public.stories add column if not exists caption text;
alter table public.stories add column if not exists status text not null default 'pending';
alter table public.stories add column if not exists created_at timestamptz not null default now();

create index if not exists stories_user_idx on public.stories (user_id, created_at desc);

alter table public.stories enable row level security;

-- Visitors may insert their own story (with or without a Supabase user row).
drop policy if exists "stories insert by anyone" on public.stories;
drop policy if exists "stories insert own" on public.stories;
create policy "stories insert own"
  on public.stories for insert
  to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

-- Everyone reads approved stories only.
drop policy if exists "stories public read approved" on public.stories;
create policy "stories public read approved"
  on public.stories for select
  to anon, authenticated
  using (status = 'approved');

-- Staff read every story (including pending) and moderate it.
drop policy if exists "stories staff read" on public.stories;
create policy "stories staff read"
  on public.stories for select
  to authenticated
  using (public.is_staff());

-- Role helper: only admin/super_admin staff may moderate stories.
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

grant select, insert on public.stories to anon, authenticated;
grant update, delete on public.stories to authenticated;

notify pgrst, 'reload schema';
