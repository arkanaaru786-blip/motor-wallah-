-- ===========================================================================
-- Dealers — one real table row per dealer account.
--
-- Run this once in Supabase → SQL Editor (it is idempotent).
--
-- Why: dealer accounts used to be written to `app_records` as one JSON blob per
-- browser (`mw_dealers_v1`). The Dealer Portal then looked the account up in
-- that browser-local blob, so a dealer created in Master Admin was invisible to
-- the portal (and to any other device), and `public.dealers` stayed empty.
--
-- Now every dealer is a row here:
--   id                the login ID shown to the dealer, e.g. MW-DLR-1001
--   dealer_code       the same value (kept for older call sites/reports)
--   name, showroom    the dealer and their business
--   mobile, email     contact + sign-in identity
--   city, category    one vehicle category per dealer
--   status            Active / Pending / Disabled
--   password_hash     salted PBKDF2-SHA256, as
--                     pbkdf2-sha256$<iterations>$<salt-b64>$<hash-b64>
--   temporary_password  true while the admin-issued password is unchanged
--
-- Security model
--   * Everyone may read the profile columns (the login page lists accounts and
--     the portal needs the dealer's category). `password_hash` is deliberately
--     NOT readable: it is not granted to anon/authenticated.
--   * Sign-in verification is done in the browser, so the hash is fetched one
--     row at a time through the `dealer_signin()` function below — never by a
--     table scan.
--   * Only staff (`is_staff()`) may create, change or delete dealers. Master
--     Admin signs in with a real Supabase staff account, so its writes carry
--     that JWT.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Replace the old profile-only shape if it is still there and still empty.
--    (dealer-category.sql created `dealers` keyed on auth.users with no login
--    credentials at all, which is why it never held a dealer.)
-- ---------------------------------------------------------------------------
do $$
declare
  has_dealer_id boolean;
  legacy_rows int;
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'dealers'
  ) then
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'dealers' and column_name = 'id'
    ) into has_dealer_id;

    if not has_dealer_id then
      select count(*) into legacy_rows from public.dealers;
      if legacy_rows > 0 then
        raise exception
          'public.dealers still has the old profile shape with % row(s). Move those rows elsewhere, then run this file again.', legacy_rows;
      end if;
      drop table public.dealers;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. The dealer table.
-- ---------------------------------------------------------------------------
create table if not exists public.dealers (
  id                 text        primary key,
  dealer_code        text        not null unique,
  -- Optional link to a Supabase auth user, kept for public.dealer_category().
  user_id            uuid        unique references auth.users (id) on delete set null,
  name               text        not null,
  showroom           text        not null,
  email              text        not null,
  mobile             text        not null unique,
  city               text        not null,
  category           text        not null
    check (category in ('cars', 'bikes', 'three-wheelers', 'scv', 'trucks', 'buses', 'tractors', 'taxi')),
  status             text        not null default 'Pending'
    check (status in ('Active', 'Pending', 'Disabled')),
  password_hash      text        not null,
  temporary_password boolean     not null default true,
  created_at         timestamptz not null default now(),
  last_login_at      timestamptz
);

-- A rerun on a table created by an earlier revision of this file tops it up.
alter table public.dealers add column if not exists dealer_code text;
alter table public.dealers add column if not exists password_hash text;
alter table public.dealers add column if not exists temporary_password boolean not null default true;
alter table public.dealers add column if not exists last_login_at timestamptz;

create index if not exists dealers_category_idx on public.dealers (category);
create index if not exists dealers_status_idx   on public.dealers (status);
create index if not exists dealers_mobile_idx   on public.dealers (mobile);

comment on column public.dealers.id is
  'Partner login ID shown to the dealer, e.g. MW-DLR-1001.';
comment on column public.dealers.password_hash is
  'pbkdf2-sha256$<iterations>$<salt-b64>$<hash-b64>. Never exposed to anon readers.';

-- ---------------------------------------------------------------------------
-- 3. Row level security.
-- ---------------------------------------------------------------------------
alter table public.dealers enable row level security;

drop policy if exists "dealers read own profile" on public.dealers;
drop policy if exists "staff read all dealers"   on public.dealers;
drop policy if exists "staff write dealers"      on public.dealers;
drop policy if exists "dealers public read"      on public.dealers;
drop policy if exists "dealers staff write"      on public.dealers;

-- The login page lists accounts and the portal reads the dealer's category, so
-- the profile columns are world-readable (password_hash is excluded by grants).
create policy "dealers public read"
  on public.dealers for select
  to anon, authenticated
  using (true);

-- Only staff create or change dealers; a dealer can never approve themselves or
-- move their own category.
create policy "dealers staff write"
  on public.dealers for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

revoke all on public.dealers from anon, authenticated;

grant select (
  id, dealer_code, name, showroom, email, mobile, city, category,
  status, temporary_password, created_at, last_login_at
) on public.dealers to anon, authenticated;

grant insert, update, delete on public.dealers to authenticated;

-- ---------------------------------------------------------------------------
-- 3b. Sign-in throttle.
--
-- One row per identity that has been typed into the partner login. Five wrong
-- passwords lock that identity for 15 minutes. The browser used to be the only
-- place counting failures, which protected nothing: the four line ghost script
-- could simply ask again from a fresh browser. The counters live here instead,
-- and no browser can read or write them (row level security is on and no policy
-- is granted; only the SECURITY DEFINER functions below touch this table).
-- ---------------------------------------------------------------------------
create table if not exists public.dealer_signin_attempts (
  identity_key text        primary key,
  failed       integer     not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);

alter table public.dealer_signin_attempts enable row level security;
revoke all on public.dealer_signin_attempts from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Identity matching + credential lookup for sign-in.
-- ---------------------------------------------------------------------------
create or replace function public.dealer_identity_key(value text)
returns text
language sql
immutable
as $$
  select upper(regexp_replace(coalesce(value, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

/**
 * Resolve the dealer a typed identity belongs to (ID, DLR-1001, MW-DLR-1001,
 * registered email or mobile) and return its row WITHOUT the password hash.
 *
 * The salt and iteration count are returned so the browser can derive a
 * PBKDF2-SHA256 candidate from the typed password; the stored hash itself never
 * leaves the database. `dealer_check_password()` below compares the candidate
 * and only answers true or false, so a leaked response cannot be brute-forced
 * offline — guessing has to go through the (throttled) function.
 *
 * `locked_seconds` is > 0 while this identity is locked out after repeated
 * failures. The row is still returned so the login page can say why.
 */
drop function if exists public.dealer_signin(text);

create or replace function public.dealer_signin(p_identity text)
returns table (
  id                 text,
  dealer_code        text,
  name               text,
  showroom           text,
  email              text,
  mobile             text,
  city               text,
  category           text,
  status             text,
  temporary_password boolean,
  salt               text,
  iterations         integer,
  locked_seconds     integer,
  created_at         timestamptz,
  last_login_at      timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  raw_identity text := coalesce(p_identity, '');
  key text := public.dealer_identity_key(p_identity);
  digits text := regexp_replace(raw_identity, '\D', '', 'g');
  attempt public.dealer_signin_attempts%rowtype;
  locked integer := 0;
begin
  select * into attempt
  from public.dealer_signin_attempts a
  where a.identity_key = key;

  if found and attempt.locked_until is not null and attempt.locked_until > now() then
    locked := ceil(extract(epoch from (attempt.locked_until - now())))::integer;
  end if;

  return query
  select d.id, d.dealer_code, d.name, d.showroom, d.email, d.mobile, d.city,
         d.category, d.status, d.temporary_password,
         case when d.password_hash like 'pbkdf2-sha256$%'
              then split_part(d.password_hash, '$', 3) end as salt,
         case when d.password_hash like 'pbkdf2-sha256$%'
              then nullif(split_part(d.password_hash, '$', 2), '')::integer end as iterations,
         locked,
         d.created_at, d.last_login_at
  from public.dealers d
  where (
      public.dealer_identity_key(d.id) = key
      or public.dealer_identity_key(d.dealer_code) = key
      -- "DLR-1001" typed without the MW- prefix still finds MW-DLR-1001.
      or (length(key) >= 6 and public.dealer_identity_key(d.id) like '%' || key)
      or lower(d.email) = lower(trim(raw_identity))
      or (length(digits) = 10 and regexp_replace(d.mobile, '\D', '', 'g') = digits)
    )
  limit 1;
end $$;

/**
 * Check a PBKDF2 candidate against the stored hash and throttle failures.
 *
 * Returns at most one row: `matched`, the attempts left before the lock, and
 * the remaining lock time when the identity is (or just became) locked. Five
 * failures lock the identity for 15 minutes; a success clears the counter.
 */
create or replace function public.dealer_check_password(p_identity text, p_candidate text)
returns table (matched boolean, remaining integer, locked_seconds integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_identity text := coalesce(p_identity, '');
  key text := public.dealer_identity_key(p_identity);
  digits text := regexp_replace(raw_identity, '\D', '', 'g');
  stored text;
  candidate text := coalesce(p_candidate, '');
  attempt public.dealer_signin_attempts%rowtype;
  has_attempt boolean := false;
  failures integer := 0;
  lock_until timestamptz := null;
begin
  if key = '' then
    return query select false, 0, 0;
    return;
  end if;

  select * into attempt
  from public.dealer_signin_attempts a
  where a.identity_key = key;
  has_attempt := found;

  if has_attempt and attempt.locked_until is not null and attempt.locked_until > now() then
    return query
      select false, 0, ceil(extract(epoch from (attempt.locked_until - now())))::integer;
    return;
  end if;

  select d.password_hash into stored
  from public.dealers d
  where (
      public.dealer_identity_key(d.id) = key
      or public.dealer_identity_key(d.dealer_code) = key
      or (length(key) >= 6 and public.dealer_identity_key(d.id) like '%' || key)
      or lower(d.email) = lower(trim(raw_identity))
      or (length(digits) = 10 and regexp_replace(d.mobile, '\D', '', 'g') = digits)
    )
  limit 1;

  -- Unknown identity, or one whose hash is not in this format: no match, and
  -- the failure is still counted so the shape of the answer does not reveal
  -- whether the account exists.
  if stored is not null
     and split_part(stored, '$', 1) = 'pbkdf2-sha256'
     and length(candidate) > 0
     and split_part(stored, '$', 4) = candidate then
    delete from public.dealer_signin_attempts a where a.identity_key = key;
    return query select true, 5, 0;
    return;
  end if;

  failures := case
    when has_attempt and (attempt.locked_until is null or attempt.locked_until <= now())
      then coalesce(attempt.failed, 0) + 1
    else 1
  end;

  if failures >= 5 then
    failures := 0;
    lock_until := now() + interval '15 minutes';
  end if;

  insert into public.dealer_signin_attempts as a (identity_key, failed, locked_until, updated_at)
  values (key, failures, lock_until, now())
  on conflict (identity_key) do update
    set failed = excluded.failed,
        locked_until = excluded.locked_until,
        updated_at = now();

  if lock_until is not null then
    return query
      select false, 0, ceil(extract(epoch from (lock_until - now())))::integer;
  else
    return query select false, greatest(0, 5 - failures), 0;
  end if;
end $$;

/** Stamp the last successful sign-in. Harmless for anyone to call. */
create or replace function public.dealer_touch_login(p_id text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.dealers set last_login_at = now() where id = p_id;
$$;

grant execute on function public.dealer_identity_key(text)                to anon, authenticated;
grant execute on function public.dealer_signin(text)                      to anon, authenticated;
grant execute on function public.dealer_check_password(text, text)        to anon, authenticated;
grant execute on function public.dealer_touch_login(text)                 to anon, authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- 5. Self-check — prints what the migration actually did.
-- ---------------------------------------------------------------------------
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'dealers' and column_name = 'password_hash')
    as dealers_password_hash_column,
  (select count(*) from public.dealers) as dealer_rows,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('dealer_signin', 'dealer_touch_login'))
    as dealer_functions,
  case
    when (select count(*) from information_schema.column_privileges
           where table_schema = 'public' and table_name = 'dealers'
             and column_name = 'password_hash' and grantee in ('anon', 'authenticated')) = 0
    then 'hash hidden from visitors'
    else 'WARNING: password_hash is readable by visitors'
  end as hash_exposure;
