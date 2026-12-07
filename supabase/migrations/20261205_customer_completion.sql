-- The Fruit Cup — Customer Completion Additive Migration (DEC-18)
-- Safe to run on top of supabase/schema.sql in Supabase Dashboard -> SQL Editor.

begin;

-- 1. Ensure auth.users always gets a matching public.profiles row (fixes FK failures when email confirmation is enabled)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, account_type, is_active)
  values (
    new.id,
    lower(new.email),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(new.email, 'Customer'), '@', 1)),
    'customer',
    true
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id, email, full_name, account_type, is_active)
select
  u.id,
  lower(u.email),
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(coalesce(u.email, 'Customer'), '@', 1)),
  'customer',
  true
from auth.users u
on conflict (id) do nothing;

-- 2. Narrow public RLS on inventory_items & store_settings and expose safe summary RPCs
drop policy if exists "Public read inventory" on public.inventory_items;
create policy "Admin read inventory" on public.inventory_items
  for select to authenticated
  using (public.is_admin_user((select auth.uid())));

drop policy if exists "Public read store settings" on public.store_settings;
create policy "Admin read store settings" on public.store_settings
  for select to authenticated
  using (public.is_admin_user((select auth.uid())));

create or replace function public.get_public_variant_availability()
returns table (variant_id uuid, in_stock boolean)
language sql
stable
security definer
set search_path = public
as $$
  select
    pv.id as variant_id,
    case
      when count(ii.id) = 0 then true
      else bool_or(ii.is_available and ii.stock_qty > 0)
    end as in_stock
  from public.product_variants pv
  left join public.inventory_items ii on ii.variant_id = pv.id
  where pv.is_active = true
  group by pv.id;
$$;

create or replace function public.get_public_store_settings()
returns table (
  city text,
  country text,
  pricing_tax_mode text,
  party_order_min_lead_hrs integer,
  is_gst_configured boolean,
  has_delivery_rules boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    s.city,
    s.country,
    s.pricing_tax_mode,
    s.party_order_min_lead_hrs,
    (coalesce(s.is_gst_registered, false) and nullif(trim(coalesce(s.gstin, '')), '') is not null and s.pricing_tax_mode <> 'UNCONFIGURED') as is_gst_configured,
    (s.delivery_rules_json is not null) as has_delivery_rules
  from public.store_settings s
  where s.id = 'default'
  limit 1;
$$;

revoke select on public.inventory_items, public.store_settings from anon;
grant execute on function public.get_public_variant_availability() to anon, authenticated;
grant execute on function public.get_public_store_settings() to anon, authenticated;

-- 3. Order discount, coupon snapshot, and scoped receipt access token hash
alter table public.orders
  add column if not exists discount_paise integer not null default 0 check (discount_paise >= 0),
  add column if not exists coupon_code_snapshot text,
  add column if not exists receipt_access_token_hash text;

create index if not exists idx_orders_customer_created on public.orders (customer_id, created_at desc);

-- 4. Coupons / Offers
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  description text,
  discount_type text not null check (discount_type in ('PERCENT', 'FLAT_PAISE')),
  discount_value integer not null check (discount_value > 0),
  min_subtotal_paise integer not null default 0 check (min_subtotal_paise >= 0),
  max_discount_paise integer check (max_discount_paise is null or max_discount_paise > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  is_public boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete cascade,
  customer_id uuid references public.profiles(id) on delete set null,
  customer_phone text not null,
  discount_paise integer not null check (discount_paise >= 0),
  created_at timestamptz not null default now(),
  unique (coupon_id, order_id)
);

create index if not exists idx_coupons_public_active on public.coupons (is_public, is_active, starts_at, ends_at);
create index if not exists idx_coupon_redemptions_coupon on public.coupon_redemptions (coupon_id);

alter table public.coupons enable row level security;
alter table public.coupon_redemptions enable row level security;

drop policy if exists "Public read active public coupons" on public.coupons;
create policy "Public read active public coupons" on public.coupons
  for select to anon, authenticated
  using (
    (
      is_public = true
      and is_active = true
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at >= now())
    )
    or public.is_admin_user((select auth.uid()))
  );

drop policy if exists "Admin manage coupons" on public.coupons;
create policy "Admin manage coupons" on public.coupons
  for all to authenticated
  using (public.is_admin_user((select auth.uid())))
  with check (public.is_admin_user((select auth.uid())));

drop policy if exists "Own or admin coupon redemptions" on public.coupon_redemptions;
create policy "Own or admin coupon redemptions" on public.coupon_redemptions
  for select to authenticated
  using ((select auth.uid()) = customer_id or public.is_admin_user((select auth.uid())));

-- 5. Verified-Purchase Product Reviews & Ratings (Default Moderation: PENDING)
create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  author_display_name text not null,
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (char_length(trim(comment)) between 5 and 800),
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, customer_id, order_id)
);

create index if not exists idx_product_reviews_product_status on public.product_reviews (product_id, status, created_at desc);

alter table public.product_reviews enable row level security;

drop policy if exists "Public read approved reviews or own" on public.product_reviews;
create policy "Public read approved reviews or own" on public.product_reviews
  for select to anon, authenticated
  using (
    status = 'APPROVED'
    or (select auth.uid()) = customer_id
    or public.is_admin_user((select auth.uid()))
  );

drop policy if exists "Verified buyer insert review" on public.product_reviews;
create policy "Verified buyer insert review" on public.product_reviews
  for insert to authenticated
  with check (
    (select auth.uid()) = customer_id
    and status = 'PENDING'
    and exists (
      select 1
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
      join public.product_variants pv on pv.id = oi.variant_id
      where o.id = public.product_reviews.order_id
        and o.customer_id = (select auth.uid())
        and o.status in ('DELIVERED', 'COMPLETED')
        and pv.product_id = public.product_reviews.product_id
    )
  );

drop policy if exists "Admin moderate reviews" on public.product_reviews;
create policy "Admin moderate reviews" on public.product_reviews
  for update to authenticated
  using (public.is_admin_user((select auth.uid())))
  with check (public.is_admin_user((select auth.uid())));

-- 6. Multi-Image & Variant Media Gallery
create table if not exists public.product_media (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  image_url text not null,
  alt_text text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_product_media_product on public.product_media (product_id, sort_order);

alter table public.product_media enable row level security;

drop policy if exists "Public read product media" on public.product_media;
create policy "Public read product media" on public.product_media
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.products p
      where p.id = product_id
        and ((p.is_active = true and p.is_placeholder = false) or public.is_admin_user((select auth.uid())))
    )
  );

drop policy if exists "Admin manage product media" on public.product_media;
create policy "Admin manage product media" on public.product_media
  for all to authenticated
  using (public.is_admin_user((select auth.uid())))
  with check (public.is_admin_user((select auth.uid())));

grant select on public.coupons, public.product_reviews, public.product_media to anon, authenticated;
grant select, insert on public.product_reviews to authenticated;
grant select, insert, update, delete on public.coupons, public.coupon_redemptions, public.product_reviews, public.product_media to authenticated;

-- 7. Atomic Customer Checkout RPC (enforces server price, stock checks/decrement, coupons, and transactional writes)
create or replace function public.create_customer_order(
  p_order_number text,
  p_customer_id uuid,
  p_branch_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_delivery_address text,
  p_delivery_postal text,
  p_fulfillment_type text,
  p_payment_method text,
  p_is_party_order boolean,
  p_requested_for timestamptz,
  p_gift_note text,
  p_coupon_code text,
  p_receipt_token_hash text,
  p_items jsonb
)
returns table (
  id uuid,
  order_number text,
  status text,
  fulfillment_type text,
  payment_method text,
  payment_status text,
  subtotal_paise integer,
  discount_paise integer,
  tax_paise integer,
  delivery_fee_paise integer,
  total_paise integer,
  coupon_code_snapshot text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_item jsonb;
  v_variant_id uuid;
  v_qty integer;
  v_unit_price integer;
  v_label text;
  v_prod_name text;
  v_prod_active boolean;
  v_prod_placeholder boolean;
  v_var_active boolean;
  v_inv_id uuid;
  v_stock_qty integer;
  v_inv_available boolean;
  v_subtotal integer := 0;
  v_discount integer := 0;
  v_total integer := 0;
  v_coupon public.coupons%rowtype;
  v_used_count integer;
  v_order_id uuid;
  v_line_total integer;
  v_snapshot_items jsonb := '[]'::jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your bag is empty.';
  end if;

  if p_payment_method = 'RAZORPAY_UPI' then
    raise exception 'Razorpay UPI gateway activates in Phase 5. Select Cash on Pickup or Cash on Delivery.';
  end if;

  if p_customer_id is not null then
    insert into public.profiles (id, email, full_name, account_type, is_active)
    values (p_customer_id, nullif(trim(coalesce(p_customer_email, '')), ''), p_customer_name, 'customer', true)
    on conflict (id) do nothing;
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_variant_id := (v_item ->> 'variantId')::uuid;
    v_qty := greatest(1, least(99, (v_item ->> 'quantity')::integer));

    select pv.price_paise, pv.label, pv.is_active, p.name, p.is_active, p.is_placeholder
    into v_unit_price, v_label, v_var_active, v_prod_name, v_prod_active, v_prod_placeholder
    from public.product_variants pv
    join public.products p on p.id = pv.product_id
    where pv.id = v_variant_id;

    if not found or not v_var_active or not v_prod_active or v_prod_placeholder then
      raise exception 'One or more selected items are unavailable.';
    end if;

    if p_branch_id is not null then
      select ii.id, ii.stock_qty, ii.is_available
      into v_inv_id, v_stock_qty, v_inv_available
      from public.inventory_items ii
      where ii.variant_id = v_variant_id and ii.branch_id = p_branch_id
      for update;

      if found then
        if not v_inv_available or v_stock_qty < v_qty then
          raise exception 'Insufficient stock for % (%).', v_prod_name, v_label;
        end if;
        update public.inventory_items
        set stock_qty = stock_qty - v_qty, updated_at = now()
        where id = v_inv_id;
      end if;
    end if;

    v_line_total := v_unit_price * v_qty;
    v_subtotal := v_subtotal + v_line_total;
    v_snapshot_items := v_snapshot_items || jsonb_build_object(
      'variant_id', v_variant_id,
      'title_snapshot', v_prod_name || ' — ' || v_label,
      'unit_price_paise', v_unit_price,
      'quantity', v_qty,
      'line_total_paise', v_line_total
    );
  end loop;

  if nullif(trim(coalesce(p_coupon_code, '')), '') is not null then
    select *
    into v_coupon
    from public.coupons
    where upper(code) = upper(trim(p_coupon_code))
      and is_active = true
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at >= now())
    for update;

    if not found then
      raise exception 'Coupon code is invalid or expired.';
    end if;

    if v_subtotal < v_coupon.min_subtotal_paise then
      raise exception 'Order subtotal does not meet the minimum amount for coupon %.', v_coupon.code;
    end if;

    if v_coupon.usage_limit is not null then
      select count(*) into v_used_count from public.coupon_redemptions where coupon_id = v_coupon.id;
      if v_used_count >= v_coupon.usage_limit then
        raise exception 'Coupon % has reached its redemption limit.', v_coupon.code;
      end if;
    end if;

    if v_coupon.discount_type = 'PERCENT' then
      v_discount := floor((v_subtotal * v_coupon.discount_value) / 100.0)::integer;
      if v_coupon.max_discount_paise is not null then
        v_discount := least(v_discount, v_coupon.max_discount_paise);
      end if;
    else
      v_discount := v_coupon.discount_value;
    end if;
    v_discount := least(v_subtotal, greatest(0, v_discount));
  end if;

  v_total := greatest(0, v_subtotal - v_discount);

  insert into public.orders (
    order_number, customer_id, branch_id, customer_name, customer_phone, customer_email,
    delivery_address, delivery_postal, fulfillment_type, status, payment_method, payment_status,
    is_party_order, requested_for, gift_note, subtotal_paise, discount_paise, tax_paise,
    delivery_fee_paise, total_paise, coupon_code_snapshot, receipt_access_token_hash
  )
  values (
    p_order_number, p_customer_id, p_branch_id, p_customer_name, p_customer_phone,
    nullif(trim(coalesce(p_customer_email, '')), ''),
    case when p_fulfillment_type = 'LOCAL_DELIVERY' then p_delivery_address else null end,
    case when p_fulfillment_type = 'LOCAL_DELIVERY' then p_delivery_postal else null end,
    p_fulfillment_type, 'PLACED', p_payment_method, 'PENDING',
    coalesce(p_is_party_order, false), p_requested_for,
    nullif(trim(coalesce(p_gift_note, '')), ''),
    v_subtotal, v_discount, 0, 0, v_total,
    case when v_coupon.id is not null then v_coupon.code else null end,
    p_receipt_token_hash
  )
  returning public.orders.id into v_order_id;

  insert into public.order_items (order_id, variant_id, title_snapshot, unit_price_paise, quantity, line_total_paise)
  select
    v_order_id,
    (elem ->> 'variant_id')::uuid,
    elem ->> 'title_snapshot',
    (elem ->> 'unit_price_paise')::integer,
    (elem ->> 'quantity')::integer,
    (elem ->> 'line_total_paise')::integer
  from jsonb_array_elements(v_snapshot_items) as elem;

  if v_coupon.id is not null and v_discount > 0 then
    insert into public.coupon_redemptions (coupon_id, order_id, customer_id, customer_phone, discount_paise)
    values (v_coupon.id, v_order_id, p_customer_id, p_customer_phone, v_discount);
  end if;

  insert into public.order_status_history (order_id, from_status, to_status, actor_id, note)
  values (v_order_id, null, 'PLACED', p_customer_id, 'Order placed by customer');

  return query
  select
    o.id, o.order_number, o.status, o.fulfillment_type, o.payment_method, o.payment_status,
    o.subtotal_paise, o.discount_paise, o.tax_paise, o.delivery_fee_paise, o.total_paise, o.coupon_code_snapshot
  from public.orders o
  where o.id = v_order_id;
end;
$$;

grant execute on function public.create_customer_order(
  text, uuid, uuid, text, text, text, text, text, text, text, boolean, timestamptz, text, text, text, jsonb
) to anon, authenticated;

-- 8. Scoped Receipt Lookup by Token Hash (for guest receipts without exposing table SELECT to anon)
create or replace function public.get_order_receipt_by_token(
  p_order_number text,
  p_token_hash text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_branch jsonb;
  v_items jsonb;
  v_history jsonb;
begin
  if nullif(trim(coalesce(p_token_hash, '')), '') is null then
    return null;
  end if;

  select *
  into v_order
  from public.orders
  where order_number = p_order_number
    and receipt_access_token_hash = p_token_hash;

  if not found then
    return null;
  end if;

  select jsonb_build_object('name', b.name, 'city', b.city)
  into v_branch
  from public.branches b
  where b.id = v_order.branch_id;

  select coalesce(jsonb_agg(to_jsonb(oi)), '[]'::jsonb)
  into v_items
  from public.order_items oi
  where oi.order_id = v_order.id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('to_status', h.to_status, 'created_at', h.created_at, 'note', h.note)
      order by h.created_at asc
    ),
    '[]'::jsonb
  )
  into v_history
  from public.order_status_history h
  where h.order_id = v_order.id;

  return jsonb_build_object(
    'id', v_order.id,
    'order_number', v_order.order_number,
    'status', v_order.status,
    'fulfillment_type', v_order.fulfillment_type,
    'payment_method', v_order.payment_method,
    'payment_status', v_order.payment_status,
    'is_party_order', v_order.is_party_order,
    'requested_for', v_order.requested_for,
    'gift_note', v_order.gift_note,
    'coupon_code_snapshot', v_order.coupon_code_snapshot,
    'subtotal_paise', v_order.subtotal_paise,
    'discount_paise', v_order.discount_paise,
    'tax_paise', v_order.tax_paise,
    'delivery_fee_paise', v_order.delivery_fee_paise,
    'total_paise', v_order.total_paise,
    'created_at', v_order.created_at,
    'branch', v_branch,
    'items', v_items,
    'statusHistory', v_history
  );
end;
$$;

grant execute on function public.get_order_receipt_by_token(text, text) to anon, authenticated;

commit;
