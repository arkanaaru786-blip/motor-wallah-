-- Motor Wallah — Server-side login lockout (KHULA fix 1)
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- One row per (scope, identity). Five wrong passwords inside 15 minutes lock
-- that identity for 15 minutes. Admin, employee, partner and dealer logins all
-- use these functions through the server (/api/admin-login, /api/employee-login
-- and /api/auth/lockout). The browser can no longer clear a lockout.
--
-- Only the service role may call these functions; the table has no public
-- policies. The server also keeps a KV fallback (OTP_KV) for local runs.

create table if not exists public.login_attempts (
  scope             text        not null check (scope in ('admin', 'employee', 'partner', 'dealer')),
  identity          text        not null,
  failed            integer     not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until      timestamptz,
  updated_at        timestamptz not null default now(),
  primary key (scope, identity)
);

create index if not exists login_attempts_locked_idx
  on public.login_attempts (scope, locked_until);

alter table public.login_attempts enable row level security;
revoke all on public.login_attempts from public, anon, authenticated;
grant all on public.login_attempts to service_role;

create or replace function public.login_attempt_key(p_identity text)
returns text
language sql
immutable
as $$
  select lower(btrim(coalesce(p_identity, '')));
$$;

-- Current state for one identity.
create or replace function public.login_attempt_status(p_scope text, p_identity text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := public.login_attempt_key(p_identity);
  v_row public.login_attempts%rowtype;
  v_locked integer := 0;
begin
  select * into v_row
  from public.login_attempts a
  where a.scope = p_scope and a.identity = v_key;

  if found and v_row.locked_until is not null and v_row.locked_until > now() then
    v_locked := ceil(extract(epoch from (v_row.locked_until - now())))::integer;
    return jsonb_build_object('locked_seconds', v_locked, 'failed', 0, 'remaining', 0);
  end if;

  return jsonb_build_object(
    'locked_seconds', 0,
    'failed', case when found and v_row.window_started_at > now() - interval '15 minutes' then v_row.failed else 0 end,
    'remaining', greatest(0, 5 - case when found and v_row.window_started_at > now() - interval '15 minutes' then v_row.failed else 0 end)
  );
end;
$$;

-- Record one failed attempt. Returns the new lock state.
create or replace function public.login_attempt_fail(p_scope text, p_identity text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := public.login_attempt_key(p_identity);
  v_row public.login_attempts%rowtype;
  v_failed integer := 1;
  v_locked integer := 0;
begin
  if v_key = '' then
    return jsonb_build_object('locked_seconds', 0, 'failed', 0, 'remaining', 5);
  end if;

  select * into v_row
  from public.login_attempts a
  where a.scope = p_scope and a.identity = v_key
  for update;

  if found then
    if v_row.locked_until is not null and v_row.locked_until > now() then
      v_locked := ceil(extract(epoch from (v_row.locked_until - now())))::integer;
      return jsonb_build_object('locked_seconds', v_locked, 'failed', 0, 'remaining', 0);
    end if;
    if v_row.window_started_at > now() - interval '15 minutes' then
      v_failed := coalesce(v_row.failed, 0) + 1;
    else
      v_failed := 1;
    end if;
  end if;

  if v_failed >= 5 then
    insert into public.login_attempts as a (scope, identity, failed, window_started_at, locked_until, updated_at)
    values (p_scope, v_key, 0, now(), now() + interval '15 minutes', now())
    on conflict (scope, identity) do update
      set failed = 0,
          window_started_at = now(),
          locked_until = now() + interval '15 minutes',
          updated_at = now();
    return jsonb_build_object('locked_seconds', 900, 'failed', 0, 'remaining', 0);
  end if;

  insert into public.login_attempts as a (scope, identity, failed, window_started_at, locked_until, updated_at)
  values (p_scope, v_key, v_failed, now(), null, now())
  on conflict (scope, identity) do update
    set failed = excluded.failed,
        window_started_at = case
          when a.window_started_at > now() - interval '15 minutes' then a.window_started_at
          else now()
        end,
        locked_until = null,
        updated_at = now();

  return jsonb_build_object('locked_seconds', 0, 'failed', v_failed, 'remaining', greatest(0, 5 - v_failed));
end;
$$;

-- Clear on a successful sign-in.
create or replace function public.login_attempt_success(p_scope text, p_identity text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.login_attempts a
  where a.scope = p_scope and a.identity = public.login_attempt_key(p_identity);
$$;

revoke all on function public.login_attempt_key(text) from public, anon, authenticated;
revoke all on function public.login_attempt_status(text, text) from public, anon, authenticated;
revoke all on function public.login_attempt_fail(text, text) from public, anon, authenticated;
revoke all on function public.login_attempt_success(text, text) from public, anon, authenticated;
grant execute on function public.login_attempt_status(text, text) to service_role;
grant execute on function public.login_attempt_fail(text, text) to service_role;
grant execute on function public.login_attempt_success(text, text) to service_role;

notify pgrst, 'reload schema';
