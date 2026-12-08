-- The Fruit Cup — Phase 5 Additive Migration (Razorpay, GST/Tax, Immutable Invoices, Shipping & Notifications)
-- IMPORTANT: Run AFTER supabase/schema.sql, 20261205_customer_completion.sql, and 20261205_staff_panel.sql.
-- Review and apply explicitly in Supabase Dashboard -> SQL Editor.

begin;

-- 1. Extend store_settings with legal/tax/invoice/notification metadata (non-secret only)
alter table public.store_settings
  add column if not exists legal_address text,
  add column if not exists seller_state text,
  add column if not exists seller_state_code text,
  add column if not exists invoice_prefix text not null default 'TFC',
  add column if not exists invoice_fiscal_year_start_month integer not null default 4
    check (invoice_fiscal_year_start_month between 1 and 12),
  add column if not exists shipping_tax_category_code text,
  add column if not exists shipping_tax_bps integer not null default 0
    check (shipping_tax_bps between 0 and 2800),
  add column if not exists email_notifications_enabled boolean not null default false,
  add column if not exists email_sender_domain text;

-- 2. Extend orders with tax split & place-of-supply snapshots
alter table public.orders
  add column if not exists customer_state text,
  add column if not exists delivery_tax_paise integer not null default 0 check (delivery_tax_paise >= 0),
  add column if not exists cgst_paise integer not null default 0 check (cgst_paise >= 0),
  add column if not exists sgst_paise integer not null default 0 check (sgst_paise >= 0),
  add column if not exists igst_paise integer not null default 0 check (igst_paise >= 0),
  add column if not exists pricing_tax_mode_snapshot text not null default 'UNCONFIGURED';

-- 3. Tax Rates / HSN-SAC Classification (populated only from owner & tax-professional confirmed values)
create table if not exists public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text not null,
  hsn_sac_code text,
  rate_bps integer not null check (rate_bps >= 0 and rate_bps <= 2800),
  is_exempt boolean not null default false,
  is_active boolean not null default true,
  effective_from timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tax_rates enable row level security;

drop policy if exists "Admin manage tax rates" on public.tax_rates;
create policy "Admin manage tax rates" on public.tax_rates
  for all to authenticated
  using (public.is_admin_user((select auth.uid())))
  with check (public.is_admin_user((select auth.uid())));

-- 4. Payment Transactions Ledger
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  customer_id uuid references public.profiles(id) on delete set null,
  provider text not null check (provider in ('razorpay', 'cash')),
  payment_method text not null check (payment_method in ('RAZORPAY_UPI', 'CASH_ON_PICKUP', 'CASH_ON_DELIVERY')),
  provider_order_id text unique,
  provider_payment_id text unique,
  provider_signature_verified boolean not null default false,
  amount_paise integer not null check (amount_paise >= 0),
  currency text not null default 'INR',
  status text not null default 'PENDING'
    check (status in ('PENDING', 'AUTHORIZED', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED', 'PARTIALLY_REFUNDED')),
  failure_reason text,
  verified_at timestamptz,
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payment_tx_order on public.payment_transactions (order_id, created_at desc);

alter table public.payment_transactions enable row level security;

drop policy if exists "Customer read own payment transactions" on public.payment_transactions;
create policy "Customer read own payment transactions" on public.payment_transactions
  for select to authenticated
  using (customer_id = (select auth.uid()) or public.is_admin_user((select auth.uid())));

-- 5. Immutable Payment Refunds Ledger
create table if not exists public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  payment_transaction_id uuid not null references public.payment_transactions(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  provider_refund_id text unique,
  idempotency_key text not null unique,
  amount_paise integer not null check (amount_paise > 0),
  reason text,
  status text not null default 'PENDING' check (status in ('PENDING', 'PROCESSED', 'FAILED')),
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payment_refunds_tx on public.payment_refunds (payment_transaction_id, created_at desc);

alter table public.payment_refunds enable row level security;

drop policy if exists "Admin read payment refunds" on public.payment_refunds;
create policy "Admin read payment refunds" on public.payment_refunds
  for select to authenticated
  using (public.is_admin_user((select auth.uid())));

-- 6. Webhook Event Deduplication Log (no anon/customer access)
create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'razorpay',
  external_event_id text not null,
  event_type text not null,
  signature_verified boolean not null default false,
  processing_status text not null default 'RECEIVED'
    check (processing_status in ('RECEIVED', 'PROCESSED', 'DUPLICATE_IGNORED', 'FAILED')),
  provider_order_id text,
  provider_payment_id text,
  error_message text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, external_event_id)
);

alter table public.webhook_events enable row level security;

drop policy if exists "Admin read webhook events" on public.webhook_events;
create policy "Admin read webhook events" on public.webhook_events
  for select to authenticated
  using (public.is_admin_user((select auth.uid())));

-- 7. Concurrency-Safe Invoice Sequences & Immutable Invoices
create table if not exists public.invoice_sequences (
  fiscal_label text primary key,
  last_number integer not null default 0 check (last_number >= 0)
);

alter table public.invoice_sequences enable row level security;

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  invoice_number text not null unique,
  fiscal_label text not null,
  document_kind text not null check (document_kind in ('NON_TAX_RECEIPT', 'TAX_INVOICE')),
  seller_legal_name text,
  seller_address text,
  seller_state text,
  seller_gstin text,
  pricing_tax_mode text not null,
  customer_name text not null,
  customer_state text,
  subtotal_paise integer not null check (subtotal_paise >= 0),
  discount_paise integer not null default 0 check (discount_paise >= 0),
  taxable_value_paise integer not null default 0 check (taxable_value_paise >= 0),
  cgst_paise integer not null default 0 check (cgst_paise >= 0),
  sgst_paise integer not null default 0 check (sgst_paise >= 0),
  igst_paise integer not null default 0 check (igst_paise >= 0),
  total_tax_paise integer not null default 0 check (total_tax_paise >= 0),
  delivery_fee_paise integer not null default 0 check (delivery_fee_paise >= 0),
  total_paise integer not null check (total_paise >= 0),
  issued_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.invoices enable row level security;

drop policy if exists "Customer or admin read invoices" on public.invoices;
create policy "Customer or admin read invoices" on public.invoices
  for select to authenticated
  using (
    public.is_admin_user((select auth.uid()))
    or exists (
      select 1 from public.orders o
      where o.id = order_id and o.customer_id = (select auth.uid())
    )
  );

create table if not exists public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  title_snapshot text not null,
  hsn_sac_code text,
  quantity integer not null check (quantity > 0),
  unit_price_paise integer not null check (unit_price_paise >= 0),
  discount_paise integer not null default 0 check (discount_paise >= 0),
  taxable_value_paise integer not null check (taxable_value_paise >= 0),
  gst_rate_bps integer not null default 0 check (gst_rate_bps >= 0),
  cgst_paise integer not null default 0 check (cgst_paise >= 0),
  sgst_paise integer not null default 0 check (sgst_paise >= 0),
  igst_paise integer not null default 0 check (igst_paise >= 0),
  line_total_paise integer not null check (line_total_paise >= 0)
);

alter table public.invoice_lines enable row level security;

drop policy if exists "Customer or admin read invoice lines" on public.invoice_lines;
create policy "Customer or admin read invoice lines" on public.invoice_lines
  for select to authenticated
  using (
    public.is_admin_user((select auth.uid()))
    or exists (
      select 1 from public.invoices inv
      join public.orders o on o.id = inv.order_id
      where inv.id = invoice_id and o.customer_id = (select auth.uid())
    )
  );

create or replace function public.issue_order_invoice(
  p_order_id uuid,
  p_fiscal_label text,
  p_prefix text,
  p_document_kind text,
  p_seller_legal_name text,
  p_seller_address text,
  p_seller_state text,
  p_seller_gstin text,
  p_pricing_tax_mode text,
  p_customer_name text,
  p_customer_state text,
  p_subtotal_paise integer,
  p_discount_paise integer,
  p_taxable_value_paise integer,
  p_cgst_paise integer,
  p_sgst_paise integer,
  p_igst_paise integer,
  p_total_tax_paise integer,
  p_delivery_fee_paise integer,
  p_total_paise integer,
  p_lines jsonb
)
returns table (
  id uuid,
  invoice_number text,
  document_kind text,
  issued_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.invoices%rowtype;
  v_seq integer;
  v_number text;
  v_invoice_id uuid;
  v_issued_at timestamptz;
  v_line jsonb;
begin
  select * into v_existing from public.invoices where order_id = p_order_id;
  if found then
    return query select v_existing.id, v_existing.invoice_number, v_existing.document_kind, v_existing.issued_at;
    return;
  end if;

  insert into public.invoice_sequences (fiscal_label, last_number)
  values (p_fiscal_label, 1)
  on conflict (fiscal_label)
  do update set last_number = public.invoice_sequences.last_number + 1
  returning last_number into v_seq;

  v_number := coalesce(nullif(trim(p_prefix), ''), 'TFC') || '-' || p_fiscal_label || '-' || lpad(v_seq::text, 6, '0');

  insert into public.invoices (
    order_id, invoice_number, fiscal_label, document_kind,
    seller_legal_name, seller_address, seller_state, seller_gstin, pricing_tax_mode,
    customer_name, customer_state,
    subtotal_paise, discount_paise, taxable_value_paise,
    cgst_paise, sgst_paise, igst_paise, total_tax_paise,
    delivery_fee_paise, total_paise
  ) values (
    p_order_id, v_number, p_fiscal_label, p_document_kind,
    p_seller_legal_name, p_seller_address, p_seller_state, p_seller_gstin, p_pricing_tax_mode,
    p_customer_name, p_customer_state,
    p_subtotal_paise, p_discount_paise, p_taxable_value_paise,
    p_cgst_paise, p_sgst_paise, p_igst_paise, p_total_tax_paise,
    p_delivery_fee_paise, p_total_paise
  )
  returning public.invoices.id, public.invoices.issued_at into v_invoice_id, v_issued_at;

  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb))
  loop
    insert into public.invoice_lines (
      invoice_id, title_snapshot, hsn_sac_code, quantity, unit_price_paise,
      discount_paise, taxable_value_paise, gst_rate_bps,
      cgst_paise, sgst_paise, igst_paise, line_total_paise
    ) values (
      v_invoice_id,
      coalesce(v_line->>'title_snapshot', 'Item'),
      nullif(v_line->>'hsn_sac_code', ''),
      greatest(1, coalesce((v_line->>'quantity')::integer, 1)),
      coalesce((v_line->>'unit_price_paise')::integer, 0),
      coalesce((v_line->>'discount_paise')::integer, 0),
      coalesce((v_line->>'taxable_value_paise')::integer, 0),
      coalesce((v_line->>'gst_rate_bps')::integer, 0),
      coalesce((v_line->>'cgst_paise')::integer, 0),
      coalesce((v_line->>'sgst_paise')::integer, 0),
      coalesce((v_line->>'igst_paise')::integer, 0),
      coalesce((v_line->>'line_total_paise')::integer, 0)
    );
  end loop;

  return query select v_invoice_id, v_number, p_document_kind, v_issued_at;
end;
$$;

-- 8. Notification Outbox (optional until SMTP/email provider is configured)
create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  channel text not null default 'email',
  recipient text not null,
  template_key text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'SENT', 'FAILED', 'SKIPPED_UNCONFIGURED')),
  attempts integer not null default 0,
  last_error text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.notification_outbox enable row level security;

drop policy if exists "Admin read notification outbox" on public.notification_outbox;
create policy "Admin read notification outbox" on public.notification_outbox
  for select to authenticated
  using (public.is_admin_user((select auth.uid())));

grant select on public.tax_rates, public.payment_transactions, public.payment_refunds, public.webhook_events, public.invoices, public.invoice_lines, public.notification_outbox to authenticated;
grant all on public.tax_rates to authenticated;
grant execute on function public.issue_order_invoice(uuid, text, text, text, text, text, text, text, text, text, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb) to authenticated;

commit;
