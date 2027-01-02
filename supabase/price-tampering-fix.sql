-- Motor Wallah — Server-side price calculation (KHULA fix 4)
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
-- Run after supabase/orders-helpdesk.sql.
--
-- What changes
--   1. public.products stores the canonical price for each product_id. Only the
--      server (service role) writes it, using the catalogue price function in
--      src/lib/catalogue-pricing.ts. Browsers can read but not change prices.
--   2. place_order ignores the price the browser sent. It reads the price from
--      public.products and sums the total itself.
--   3. place_order is no longer callable by browsers: execute is revoked from
--      anon/authenticated and granted to service_role only. The API route
--      /api/orders verifies the caller's JWT, computes the prices on the server
--      and calls place_order with p_customer_id.

create table if not exists public.products (
  id         text primary key,
  name       text not null default '',
  item_type  text not null check (item_type in ('parts', 'decor')),
  price      numeric(12,2) not null check (price >= 0),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_type_active_idx on public.products (item_type, is_active);

alter table public.products enable row level security;

drop policy if exists "products public read" on public.products;
create policy "products public read" on public.products
  for select to anon, authenticated
  using (is_active = true);

revoke all on public.products from anon, authenticated;
grant select on public.products to anon, authenticated;
grant all on public.products to service_role;

-- Drop the old browser-callable signature first (5 arguments).
drop function if exists public.place_order(uuid, text, jsonb, jsonb, text);

create or replace function public.place_order(
  p_shop_id     uuid,
  p_item_type   text,
  p_items       jsonb,
  p_delivery    jsonb default '{}'::jsonb,
  p_notes       text  default null,
  p_customer_id uuid  default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid      uuid := coalesce(p_customer_id, auth.uid());
  v_order    public.orders%rowtype;
  v_total    numeric(12,2) := 0;
  v_item     jsonb;
  v_qty      integer;
  v_price    numeric(12,2);
  v_product_id text;
  v_ref      text;
  v_delivery jsonb := coalesce(p_delivery, '{}'::jsonb);
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  if p_item_type is null or p_item_type not in ('parts', 'decor') then
    raise exception 'invalid_item_type';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items';
  end if;

  if jsonb_array_length(p_items) > 100 then
    raise exception 'too_many_items';
  end if;

  if not exists (select 1 from public.shops s where s.id = p_shop_id and s.is_active) then
    raise exception 'shop_not_found';
  end if;

  -- The browser price is ignored. Every line is priced from public.products.
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := trim(coalesce(v_item ->> 'product_id', ''));

    if jsonb_typeof(v_item) <> 'object'
       or v_product_id = ''
       or (v_item ->> 'quantity') is null
       or (v_item ->> 'quantity') !~ '^[0-9]+$' then
      raise exception 'invalid_item';
    end if;

    v_qty := (v_item ->> 'quantity')::integer;
    if v_qty < 1 or v_qty > 999 then
      raise exception 'invalid_item';
    end if;

    select p.price into v_price
    from public.products p
    where p.id = v_product_id
      and p.item_type = p_item_type
      and p.is_active
    limit 1;

    if v_price is null then
      raise exception 'invalid_item';
    end if;

    v_total := v_total + (v_qty * v_price);
  end loop;

  v_ref := 'MW-' || case when p_item_type = 'decor' then 'DCR' else 'ORD' end
           || '-' || lpad(nextval('public.order_ref_seq')::text, 5, '0');

  insert into public.orders (
    order_ref, customer_id, shop_id, item_type, total_amount,
    delivery_name, delivery_mobile, delivery_city, delivery_address, delivery_pincode, notes
  )
  values (
    v_ref, v_uid, p_shop_id, p_item_type, round(v_total, 2),
    nullif(trim(coalesce(v_delivery ->> 'name', '')), ''),
    nullif(trim(coalesce(v_delivery ->> 'mobile', '')), ''),
    nullif(trim(coalesce(v_delivery ->> 'city', '')), ''),
    nullif(trim(coalesce(v_delivery ->> 'address', '')), ''),
    nullif(trim(coalesce(v_delivery ->> 'pincode', '')), ''),
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning * into v_order;

  insert into public.order_items (order_id, product_id, name, quantity, price)
  select
    v_order.id,
    trim(i ->> 'product_id'),
    nullif(trim(coalesce(i ->> 'name', '')), ''),
    (i ->> 'quantity')::integer,
    p.price
  from jsonb_array_elements(p_items) i
  join public.products p
    on p.id = trim(i ->> 'product_id')
   and p.item_type = p_item_type
   and p.is_active;

  return to_jsonb(v_order) || jsonb_build_object(
    'order_items',
    coalesce(
      (select jsonb_agg(to_jsonb(oi) order by oi.product_id)
       from public.order_items oi where oi.order_id = v_order.id),
      '[]'::jsonb
    )
  );
end;
$$;

revoke all on function public.place_order(uuid, text, jsonb, jsonb, text, uuid) from public, anon, authenticated;
grant execute on function public.place_order(uuid, text, jsonb, jsonb, text, uuid) to service_role;

notify pgrst, 'reload schema';
