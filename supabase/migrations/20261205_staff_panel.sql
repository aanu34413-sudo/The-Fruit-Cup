-- The Fruit Cup — Phase 3 Staff Panel & Management System Additive Migration
-- Separate from supabase/migrations/20261205_customer_completion.sql.
-- Review and run in Supabase Dashboard -> SQL Editor when ready.

begin;

-- 1. Allow admins to create/repair profiles rows for staff members alongside self-creation
drop policy if exists "Users can create own profile" on public.profiles;
create policy "Users can create own profile" on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id or public.is_admin_user((select auth.uid())));

create or replace function public.admin_ensure_profile_for_email(
  p_email text,
  p_full_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid := auth.uid();
  v_user auth.users%rowtype;
begin
  if v_actor is null or not public.is_admin_user(v_actor) then
    raise exception 'Forbidden: administrator access required.';
  end if;

  select * into v_user
  from auth.users
  where lower(email) = lower(trim(p_email))
  limit 1;

  if not found then
    return null;
  end if;

  insert into public.profiles (id, email, full_name, account_type, is_active)
  values (
    v_user.id,
    lower(v_user.email),
    coalesce(nullif(trim(coalesce(p_full_name, '')), ''), nullif(trim(v_user.raw_user_meta_data ->> 'full_name'), ''), split_part(lower(v_user.email), '@', 1)),
    'staff',
    true
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(nullif(trim(coalesce(p_full_name, '')), ''), public.profiles.full_name);

  return v_user.id;
end;
$$;

grant execute on function public.admin_ensure_profile_for_email(text, text) to authenticated;

-- 2. Extend staff_profiles with optional operational branch assignment & updated_at
alter table public.staff_profiles
  add column if not exists assigned_branch_id uuid references public.branches(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

-- Helper: checks whether a user currently holds an active non-suspended staff role
create or replace function public.is_active_staff_role(check_uid uuid, target_role_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join public.user_roles ur on ur.user_id = p.id
    join public.roles r on r.id = ur.role_id
    left join public.staff_profiles sp on sp.user_id = p.id
    where p.id = check_uid
      and p.is_active = true
      and ur.is_active = true
      and r.is_active = true
      and r.key = target_role_key
      and coalesce(sp.status, 'active') = 'active'
  );
$$;

-- 2. Role-ceiling Individual Permission Overrides
create table if not exists public.user_permission_overrides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  permission text not null,
  allowed boolean not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (user_id, permission)
);

create index if not exists idx_user_permission_overrides_user on public.user_permission_overrides (user_id);

alter table public.user_permission_overrides enable row level security;

drop policy if exists "Read own or admin permission overrides" on public.user_permission_overrides;
create policy "Read own or admin permission overrides" on public.user_permission_overrides
  for select to authenticated
  using ((select auth.uid()) = user_id or public.is_admin_user((select auth.uid())));

drop policy if exists "Admin manages permission overrides" on public.user_permission_overrides;
create policy "Admin manages permission overrides" on public.user_permission_overrides
  for all to authenticated
  using (public.is_admin_user((select auth.uid())))
  with check (public.is_admin_user((select auth.uid())));

-- 3. Append-only Audit Logs (readable only by Admins)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created on public.audit_logs (created_at desc);
create index if not exists idx_audit_logs_target on public.audit_logs (target_type, target_id);

alter table public.audit_logs enable row level security;

drop policy if exists "Admin read audit logs" on public.audit_logs;
create policy "Admin read audit logs" on public.audit_logs
  for select to authenticated
  using (public.is_admin_user((select auth.uid())));

drop policy if exists "Admin insert audit logs" on public.audit_logs;
create policy "Admin insert audit logs" on public.audit_logs
  for insert to authenticated
  with check (public.is_admin_user((select auth.uid())) and actor_id = (select auth.uid()));

-- 4. Least-Privilege Staff Read Policies on Orders, Items & History
-- Keep raw table UPDATE restricted to Admins; staff status updates go through atomic RPC below.
drop policy if exists "Order staff read active prep queue" on public.orders;
create policy "Order staff read active prep queue" on public.orders
  for select to authenticated
  using (public.is_active_staff_role((select auth.uid()), 'order_staff'));

drop policy if exists "Delivery staff read assigned deliveries" on public.orders;
create policy "Delivery staff read assigned deliveries" on public.orders
  for select to authenticated
  using (
    public.is_active_staff_role((select auth.uid()), 'delivery_staff')
    and delivery_staff_id = (select auth.uid())
    and fulfillment_type = 'LOCAL_DELIVERY'
  );

drop policy if exists "Order staff read order items" on public.order_items;
create policy "Order staff read order items" on public.order_items
  for select to authenticated
  using (public.is_active_staff_role((select auth.uid()), 'order_staff'));

drop policy if exists "Delivery staff read assigned order items" on public.order_items;
create policy "Delivery staff read assigned order items" on public.order_items
  for select to authenticated
  using (
    public.is_active_staff_role((select auth.uid()), 'delivery_staff')
    and exists (
      select 1 from public.orders o
      where o.id = order_id
        and o.delivery_staff_id = (select auth.uid())
        and o.fulfillment_type = 'LOCAL_DELIVERY'
    )
  );

drop policy if exists "Order staff read status history" on public.order_status_history;
create policy "Order staff read status history" on public.order_status_history
  for select to authenticated
  using (public.is_active_staff_role((select auth.uid()), 'order_staff'));

drop policy if exists "Delivery staff read assigned status history" on public.order_status_history;
create policy "Delivery staff read assigned status history" on public.order_status_history
  for select to authenticated
  using (
    public.is_active_staff_role((select auth.uid()), 'delivery_staff')
    and exists (
      select 1 from public.orders o
      where o.id = order_id
        and o.delivery_staff_id = (select auth.uid())
        and o.fulfillment_type = 'LOCAL_DELIVERY'
    )
  );

-- 5. Atomic Staff Order Transition RPC (enforces expectedFromStatus, assignment scope, history, and audit log)
create or replace function public.staff_transition_order_status(
  p_order_id uuid,
  p_expected_from_status text,
  p_to_status text,
  p_note text default null
)
returns table (
  id uuid,
  order_number text,
  status text,
  fulfillment_type text,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_is_admin boolean := public.is_admin_user(v_actor);
  v_is_order_staff boolean := public.is_active_staff_role(v_actor, 'order_staff');
  v_is_delivery_staff boolean := public.is_active_staff_role(v_actor, 'delivery_staff');
  v_ov_allowed boolean;
begin
  if v_actor is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_order from public.orders where public.orders.id = p_order_id for update;
  if not found then
    raise exception 'Order not found.';
  end if;

  if v_order.status <> p_expected_from_status then
    raise exception 'Stale order status: order is currently % (expected %).', v_order.status, p_expected_from_status;
  end if;

  if not v_is_admin then
    if v_is_order_staff then
      select allowed into v_ov_allowed
      from public.user_permission_overrides
      where user_id = v_actor and permission = 'orders:update_prep_status';
      if coalesce(v_ov_allowed, true) = false then
        raise exception 'Permission orders:update_prep_status revoked for this user.';
      end if;

      if not (
        (v_order.status = 'PLACED' and p_to_status = 'CONFIRMED') or
        (v_order.status = 'CONFIRMED' and p_to_status = 'PREPARING') or
        (v_order.status = 'PREPARING' and v_order.fulfillment_type = 'PICKUP' and p_to_status = 'READY_FOR_PICKUP') or
        (v_order.status = 'READY_FOR_PICKUP' and v_order.fulfillment_type = 'PICKUP' and p_to_status = 'COMPLETED') or
        (v_order.status = 'PREPARING' and v_order.fulfillment_type = 'LOCAL_DELIVERY' and p_to_status = 'OUT_FOR_DELIVERY')
      ) then
        raise exception 'Transition % -> % not permitted for ORDER_STAFF.', v_order.status, p_to_status;
      end if;
    elsif v_is_delivery_staff then
      select allowed into v_ov_allowed
      from public.user_permission_overrides
      where user_id = v_actor and permission = 'deliveries:update_assigned_status';
      if coalesce(v_ov_allowed, true) = false then
        raise exception 'Permission deliveries:update_assigned_status revoked for this user.';
      end if;

      if v_order.delivery_staff_id <> v_actor or v_order.fulfillment_type <> 'LOCAL_DELIVERY' then
        raise exception 'Forbidden: delivery not assigned to your account.';
      end if;

      if not (
        (v_order.status = 'PREPARING' and p_to_status = 'OUT_FOR_DELIVERY') or
        (v_order.status = 'OUT_FOR_DELIVERY' and p_to_status = 'DELIVERED')
      ) then
        raise exception 'Transition % -> % not permitted for DELIVERY_STAFF.', v_order.status, p_to_status;
      end if;
    else
      raise exception 'Forbidden: staff role required.';
    end if;
  end if;

  update public.orders
  set status = p_to_status, updated_at = now()
  where public.orders.id = p_order_id;

  insert into public.order_status_history (order_id, from_status, to_status, actor_id, note)
  values (p_order_id, v_order.status, p_to_status, v_actor, nullif(trim(coalesce(p_note, '')), ''));

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_actor,
    'ORDER_STATUS_TRANSITION',
    'order',
    p_order_id::text,
    jsonb_build_object('order_number', v_order.order_number, 'from', v_order.status, 'to', p_to_status)
  );

  return query
  select o.id, o.order_number, o.status, o.fulfillment_type, o.updated_at
  from public.orders o
  where o.id = p_order_id;
end;
$$;

grant select on public.user_permission_overrides, public.audit_logs to authenticated;
grant insert on public.audit_logs to authenticated;
grant execute on function public.is_active_staff_role(uuid, text) to authenticated;
grant execute on function public.staff_transition_order_status(uuid, text, text, text) to authenticated;

commit;
