-- Motor Wallah — Restrict anonymous story inserts and rate limit per user
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Before this fix, the `stories` insert policy accepted rows with
-- `user_id is null`, so anyone with the publishable key could insert unlimited
-- anonymous spam. Now a row needs a real Supabase session (auth.uid() is not
-- null) and the same user may insert at most 5 stories per rolling 24 hours.

alter table public.stories
  add column if not exists user_id uuid default auth.uid() references auth.users (id) on delete set null;
alter table public.stories add column if not exists created_at timestamptz not null default now();

create index if not exists stories_user_idx on public.stories (user_id, created_at desc);

create or replace function public.story_insert_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and (
      select count(*)
      from public.stories
      where user_id = auth.uid()
        and created_at > now() - interval '1 day'
    ) < 5;
$$;

revoke all on function public.story_insert_allowed() from public;
grant execute on function public.story_insert_allowed() to authenticated;

revoke insert on public.stories from anon;
grant insert on public.stories to authenticated;

drop policy if exists "stories insert by anyone" on public.stories;
drop policy if exists "stories insert own" on public.stories;
create policy "stories insert own"
  on public.stories for insert
  to authenticated
  with check (
    auth.uid() is not null
    and user_id = auth.uid()
    and public.story_insert_allowed()
  );

notify pgrst, 'reload schema';
