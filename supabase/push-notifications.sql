-- Web Push subscriptions for customer and partner devices.
-- Run this once in the Supabase SQL Editor. Safe to run again.
--
-- Only the server (service role key, used by /api/push/*) reads and writes
-- this table. RLS is on with no public policies, so the anon key cannot see
-- or change any device endpoint.

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('customer', 'partner')),
  owner_id text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  email text,
  mobile text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_owner_idx
  on public.push_subscriptions (audience, owner_id);

alter table public.push_subscriptions enable row level security;

-- Service role bypasses RLS. No public policies on purpose.
revoke all on table public.push_subscriptions from anon, authenticated;

-- Keep updated_at current on upsert.
create or replace function public.touch_push_subscription_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists push_subscriptions_touch_updated_at on public.push_subscriptions;
create trigger push_subscriptions_touch_updated_at
  before update on public.push_subscriptions
  for each row execute function public.touch_push_subscription_updated_at();

notify pgrst, 'reload schema';
