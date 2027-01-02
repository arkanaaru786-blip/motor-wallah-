-- Motor Wallah — Server-side Spin & Win, coupons and loyalty wallet
-- (KHULA fix 5)
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
-- Run after supabase/spin-daily.sql (this file creates it if missing).
--
-- The prize, the points and the coupon code are chosen here, inside one
-- transaction together with the daily spin claim. Coupons live in public.coupons
-- and are marked used only through redeem_coupon(). Loyalty balances live in
-- public.loyalty_wallets with an idempotent ledger. Browsers cannot write these
-- tables directly; the server routes /api/spin, /api/loyalty and
-- /api/coupons/redeem call the functions with the service role.

create table if not exists public.spin_daily (
  mobile      text not null,
  spin_date   date not null default ((now() at time zone 'Asia/Kolkata')::date),
  created_at  timestamptz not null default now(),
  primary key (mobile, spin_date)
);

create table if not exists public.coupons (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  user_id    uuid references auth.users (id) on delete set null,
  mobile     text not null default '',
  prize      text not null,
  points     integer not null default 0 check (points >= 0),
  used       boolean not null default false,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists coupons_used_idx on public.coupons (used, created_at desc);
create index if not exists coupons_mobile_idx on public.coupons (mobile);

create table if not exists public.loyalty_wallets (
  mobile     text primary key,
  user_id    uuid references auth.users (id) on delete set null,
  points     integer not null default 0 check (points >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.loyalty_ledger (
  id         uuid primary key default gen_random_uuid(),
  mobile     text not null references public.loyalty_wallets (mobile) on delete cascade,
  delta      integer not null,
  kind       text not null check (kind in ('earn', 'redeem')),
  ref        text not null,
  note       text not null default '',
  created_at timestamptz not null default now(),
  unique (mobile, ref, kind)
);

alter table public.spin_daily       enable row level security;
alter table public.coupons          enable row level security;
alter table public.loyalty_wallets  enable row level security;
alter table public.loyalty_ledger   enable row level security;

revoke all on public.coupons, public.loyalty_wallets, public.loyalty_ledger from public, anon, authenticated;
grant all on public.coupons, public.loyalty_wallets, public.loyalty_ledger to service_role;
revoke insert, update, delete on public.spin_daily from anon, authenticated;

-- Normalise an Indian mobile number to its last 10 digits.
create or replace function public.spin_mobile(p_raw text)
returns text
language sql
immutable
as $$
  select right(regexp_replace(coalesce(p_raw, ''), '\D', '', 'g'), 10);
$$;

create or replace function public.spin_mobile_ok(p_mobile text)
returns boolean
language sql
immutable
as $$
  select p_mobile ~ '^[6-9][0-9]{9}$';
$$;

-- Read a wallet balance.
create or replace function public.loyalty_balance(p_mobile text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select w.points from public.loyalty_wallets w where w.mobile = public.spin_mobile(p_mobile)),
    0
  );
$$;

-- Credit points once per (mobile, ref). Returns the new balance and what was awarded.
create or replace function public.loyalty_earn(
  p_mobile text,
  p_points integer,
  p_ref text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mobile text := public.spin_mobile(p_mobile);
  v_points integer := greatest(0, least(coalesce(p_points, 0), 100000));
  v_ref text := nullif(btrim(coalesce(p_ref, '')), '');
  v_inserted integer := 0;
  v_balance integer;
begin
  if not public.spin_mobile_ok(v_mobile) then
    raise exception 'invalid_mobile';
  end if;
  if v_points <= 0 or v_ref is null then
    return jsonb_build_object('ok', false, 'awarded', 0, 'points', public.loyalty_balance(v_mobile));
  end if;

  insert into public.loyalty_wallets (mobile, points, updated_at)
  values (v_mobile, 0, now())
  on conflict (mobile) do nothing;

  insert into public.loyalty_ledger (mobile, delta, kind, ref, note)
  values (v_mobile, v_points, 'earn', v_ref, coalesce(p_note, ''))
  on conflict (mobile, ref, kind) do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    update public.loyalty_wallets
       set points = points + v_points,
           updated_at = now()
     where mobile = v_mobile;
    v_balance := public.loyalty_balance(v_mobile);
    return jsonb_build_object('ok', true, 'awarded', v_points, 'points', v_balance);
  end if;

  return jsonb_build_object('ok', true, 'awarded', 0, 'points', public.loyalty_balance(v_mobile));
end;
$$;

-- Spend points once per (mobile, ref). The platform fee cap is 30 points per order.
create or replace function public.loyalty_redeem(
  p_mobile text,
  p_points integer,
  p_ref text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mobile text := public.spin_mobile(p_mobile);
  v_requested integer := greatest(0, least(coalesce(p_points, 0), 30));
  v_ref text := nullif(btrim(coalesce(p_ref, '')), '');
  v_wallet public.loyalty_wallets%rowtype;
  v_spend integer := 0;
  v_inserted integer := 0;
begin
  if not public.spin_mobile_ok(v_mobile) then
    raise exception 'invalid_mobile';
  end if;
  if v_ref is null or v_requested <= 0 then
    return jsonb_build_object('ok', false, 'discount', 0, 'points', public.loyalty_balance(v_mobile), 'error', 'No points to apply.');
  end if;

  select * into v_wallet
  from public.loyalty_wallets w
  where w.mobile = v_mobile
  for update;

  if not found or v_wallet.points <= 0 then
    return jsonb_build_object('ok', false, 'discount', 0, 'points', 0, 'error', 'No points to apply.');
  end if;

  -- Already spent for this order: idempotent, no second deduction.
  if exists (
    select 1 from public.loyalty_ledger l
    where l.mobile = v_mobile and l.ref = v_ref and l.kind = 'redeem'
  ) then
    return jsonb_build_object('ok', true, 'discount', 0, 'points', v_wallet.points);
  end if;

  v_spend := least(v_requested, v_wallet.points);

  insert into public.loyalty_ledger (mobile, delta, kind, ref, note)
  values (v_mobile, -v_spend, 'redeem', v_ref, 'Platform fee waived on ' || v_ref);

  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return jsonb_build_object('ok', true, 'discount', 0, 'points', v_wallet.points);
  end if;

  update public.loyalty_wallets
     set points = points - v_spend,
         updated_at = now()
   where mobile = v_mobile;

  return jsonb_build_object(
    'ok', true,
    'discount', v_spend,
    'points', public.loyalty_balance(v_mobile)
  );
end;
$$;

-- One spin claim + prize + points + coupon in a single transaction.
create or replace function public.spin_play(p_mobile text, p_user_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mobile text := public.spin_mobile(p_mobile);
  v_today date := ((now() at time zone 'Asia/Kolkata')::date);
  v_slice integer;
  v_code text;
  v_codes text[] := array['MW-SPIN-', 'MW-SPIN-'];
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_prize_id text;
  v_prize_label text;
  v_points integer;
  v_balance integer;
  v_earned jsonb;
  i integer;
begin
  if not public.spin_mobile_ok(v_mobile) then
    raise exception 'invalid_mobile';
  end if;

  insert into public.spin_daily (mobile, spin_date)
  values (v_mobile, v_today)
  on conflict (mobile, spin_date) do nothing;

  if not found then
    return jsonb_build_object('ok', false, 'already_spun', true, 'error', 'You have already used your spin today. Come back tomorrow!');
  end if;

  v_slice := floor(random() * 6)::integer;
  v_prize_id := (array['points-10', 'points-20', 'points-50-a', 'points-50-b', 'points-100', 'points-200'])[v_slice + 1];
  v_prize_label := (array['10 Points', '20 Points', '50 Points', '50 Points', '100 Points', '200 Points'])[v_slice + 1];
  v_points := (array[10, 20, 50, 50, 100, 200])[v_slice + 1];

  v_code := 'MW-SPIN-';
  for i in 1..4 loop
    v_code := v_code || substr(v_alphabet, floor(random() * length(v_alphabet))::integer + 1, 1);
  end loop;

  insert into public.coupons (code, user_id, mobile, prize, points)
  values (v_code, p_user_id, v_mobile, v_prize_id, v_points);

  v_earned := public.loyalty_earn(
    v_mobile,
    v_points,
    'spin:' || v_today::text || ':' || v_mobile,
    'Spin & Win — ' || v_prize_label
  );
  v_balance := coalesce((v_earned ->> 'points')::integer, public.loyalty_balance(v_mobile));

  return jsonb_build_object(
    'ok', true,
    'slice', v_slice,
    'prize_id', v_prize_id,
    'prize', v_prize_label,
    'points', v_points,
    'awarded', coalesce((v_earned ->> 'awarded')::integer, 0),
    'balance', v_balance,
    'code', v_code,
    'mobile', v_mobile,
    'created_at', now()
  );
end;
$$;

-- Mark one coupon code used. The used flag is checked and set atomically.
create or replace function public.redeem_coupon(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_coupon public.coupons%rowtype;
begin
  if v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'Enter a coupon code.');
  end if;

  select * into v_coupon from public.coupons c where c.code = v_code for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'That coupon code is not valid.');
  end if;
  if v_coupon.used then
    return jsonb_build_object('ok', false, 'error', 'This coupon has already been used.');
  end if;

  update public.coupons
     set used = true,
         used_at = now()
   where id = v_coupon.id and used = false;

  return jsonb_build_object(
    'ok', true,
    'code', v_coupon.code,
    'prize', v_coupon.prize,
    'points', v_coupon.points
  );
end;
$$;

revoke all on function public.spin_mobile(text) from public, anon, authenticated;
revoke all on function public.spin_mobile_ok(text) from public, anon, authenticated;
revoke all on function public.loyalty_balance(text) from public, anon, authenticated;
revoke all on function public.loyalty_earn(text, integer, text, text) from public, anon, authenticated;
revoke all on function public.loyalty_redeem(text, integer, text) from public, anon, authenticated;
revoke all on function public.spin_play(text, uuid) from public, anon, authenticated;
revoke all on function public.redeem_coupon(text) from public, anon, authenticated;

grant execute on function public.loyalty_balance(text) to service_role;
grant execute on function public.loyalty_earn(text, integer, text, text) to service_role;
grant execute on function public.loyalty_redeem(text, integer, text) to service_role;
grant execute on function public.spin_play(text, uuid) to service_role;
grant execute on function public.redeem_coupon(text) to service_role;

notify pgrst, 'reload schema';
