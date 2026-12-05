-- Subscriptions, carts, orders, payments, ledger, refunds, payouts, commission.

create table commerce.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  audience text not null check (audience in ('vendor', 'provider')),
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null,
  interval_months smallint not null default 1 check (interval_months > 0),
  is_active boolean not null default true,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

create table commerce.subscriptions (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null unique references vendors(id),
  plan_id uuid not null references commerce.subscription_plans(id),
  status text not null default 'pending_payment'
    check (status in ('pending_payment', 'active', 'past_due', 'grace_period', 'suspended', 'cancelled', 'expired')),
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_until timestamptz,
  cancel_at_period_end boolean not null default false,
  cancelled_at timestamptz,
  renewal_method text not null default 'prompt' check (renewal_method in ('card_auto', 'prompt')),
  provider_authorization text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger subscriptions_touch before update on commerce.subscriptions for each row execute function app.touch_updated_at();

create table commerce.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.ref_number('INV'),
  subscription_id uuid not null references commerce.subscriptions(id),
  vendor_id uuid not null references vendors(id),
  period_start timestamptz not null,
  period_end timestamptz not null,
  reference_amount_minor bigint not null,
  reference_currency char(3) not null,
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null,
  fx_rate numeric(18, 8),
  status text not null default 'open' check (status in ('open', 'paid', 'failed', 'void')),
  due_at timestamptz not null,
  paid_at timestamptz,
  payment_intent_id uuid,
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  check (period_end > period_start),
  unique (subscription_id, period_start)
);

-- Entitlement: a vendor may publish and sell only while active or in grace.
create function app.vendor_can_sell(v uuid) returns boolean
language sql stable security definer set search_path = public, app, commerce as $$
  select exists (
    select 1 from vendors ve
    left join commerce.subscriptions s on s.vendor_id = ve.id
    where ve.id = v and ve.status = 'approved'
      and (
        ve.subscription_exempt
        or (s.status = 'active' and s.current_period_end > now())
        or (s.status = 'grace_period' and s.grace_until > now())
      )
  )
$$;

create table commerce.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references users(id) on delete cascade,
  anon_token_hash bytea unique,
  updated_at timestamptz not null default now(),
  check (user_id is not null or anon_token_hash is not null)
);

create table commerce.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references commerce.carts(id) on delete cascade,
  variant_id uuid not null references product_variants(id) on delete cascade,
  quantity integer not null check (quantity between 1 and 99),
  saved_for_later boolean not null default false,
  added_at timestamptz not null default now(),
  unique (cart_id, variant_id)
);

create table commerce.orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.ref_number('BM'),
  customer_id uuid not null references users(id),
  email citext not null,
  phone text not null,
  shipping_address jsonb not null,
  currency char(3) not null,
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  delivery_minor bigint not null default 0 check (delivery_minor >= 0),
  total_minor bigint not null check (total_minor >= 0),
  status text not null default 'pending_payment' check (status in (
    'pending_payment', 'paid', 'processing', 'ready_for_dispatch', 'shipped', 'delivered',
    'cancelled', 'refund_requested', 'refunded', 'payment_failed', 'expired')),
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'paid', 'failed', 'refunded', 'partially_refunded')),
  source text not null default 'cart' check (source in ('cart', 'quote')),
  quote_id uuid,
  expires_at timestamptz not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (total_minor = subtotal_minor - discount_minor + delivery_minor)
);
create trigger orders_touch before update on commerce.orders for each row execute function app.touch_updated_at();
create index orders_customer_idx on commerce.orders(customer_id, created_at desc);
create index orders_status_idx on commerce.orders(status, expires_at);

create table commerce.vendor_orders (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references commerce.orders(id) on delete cascade,
  vendor_id uuid not null references vendors(id),
  number text not null unique,
  subtotal_minor bigint not null check (subtotal_minor >= 0),
  discount_minor bigint not null default 0,
  delivery_minor bigint not null default 0,
  commission_minor bigint not null default 0 check (commission_minor >= 0),
  vendor_net_minor bigint not null,
  commission_rule_id uuid,
  fulfilment_status text not null default 'awaiting_payment' check (fulfilment_status in (
    'awaiting_payment', 'pending', 'processing', 'ready_for_dispatch', 'shipped', 'delivered', 'cancelled')),
  carrier text,
  tracking_number text,
  shipped_at timestamptz,
  delivered_at timestamptz,
  payout_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, vendor_id),
  check (vendor_net_minor = subtotal_minor - discount_minor + delivery_minor - commission_minor)
);
create trigger vendor_orders_touch before update on commerce.vendor_orders for each row execute function app.touch_updated_at();
create index vendor_orders_vendor_idx on commerce.vendor_orders(vendor_id, created_at desc);

create table commerce.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references commerce.orders(id) on delete cascade,
  vendor_order_id uuid not null references commerce.vendor_orders(id) on delete cascade,
  product_id uuid not null references products(id),
  variant_id uuid references product_variants(id),
  product_name text not null,
  variant_name text not null,
  sku text not null,
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  compare_at_minor bigint,
  quantity integer not null check (quantity > 0),
  line_total_minor bigint not null,
  check (line_total_minor = unit_price_minor * quantity)
);
create index order_items_order_idx on commerce.order_items(order_id);

create table commerce.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references commerce.orders(id) on delete cascade,
  vendor_order_id uuid references commerce.vendor_orders(id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_id uuid references users(id),
  note text,
  created_at timestamptz not null default now()
);
create index order_events_order_idx on commerce.order_events(order_id, created_at);

-- Payments. One intent per thing being paid for. Only a verified provider
-- event or reconciliation can move an intent to succeeded.
create table commerce.payment_intents (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default app.ref_number('PAY'),
  purpose text not null check (purpose in ('order', 'subscription', 'booking')),
  purpose_id uuid not null,
  user_id uuid not null references users(id),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  provider text not null,
  provider_reference text,
  checkout_url text,
  status text not null default 'created'
    check (status in ('created', 'pending', 'succeeded', 'failed', 'cancelled', 'expired')),
  failure_reason text,
  channel text,
  provider_fee_minor bigint,
  succeeded_at timestamptz,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger payment_intents_touch before update on commerce.payment_intents for each row execute function app.touch_updated_at();
create index payment_intents_purpose_idx on commerce.payment_intents(purpose, purpose_id);
create index payment_intents_pending_idx on commerce.payment_intents(status, created_at) where status in ('created', 'pending');

create table commerce.payment_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_key text not null,
  event_type text not null,
  payload jsonb not null,
  signature_valid boolean not null,
  outcome text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_key)
);

-- Double-entry ledger. Each transaction's entries sum to zero per currency.
create table commerce.ledger_entries (
  id bigint generated always as identity primary key,
  txn_id uuid not null,
  account text not null check (account in (
    'provider_clearing', 'vendor_payable', 'provider_payable', 'platform_commission',
    'subscription_revenue', 'payment_fees', 'refunds_payable', 'payouts')),
  vendor_id uuid references vendors(id),
  provider_id uuid,
  amount_minor bigint not null,
  currency char(3) not null,
  ref_type text not null,
  ref_id uuid not null,
  memo text,
  created_at timestamptz not null default now()
);
create index ledger_txn_idx on commerce.ledger_entries(txn_id);
create index ledger_vendor_idx on commerce.ledger_entries(vendor_id, account);
create trigger ledger_no_change before update or delete on commerce.ledger_entries
  for each row execute function audit.refuse_change();

create table commerce.refunds (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.ref_number('RF'),
  payment_intent_id uuid not null references commerce.payment_intents(id),
  order_id uuid references commerce.orders(id),
  vendor_order_id uuid references commerce.vendor_orders(id),
  booking_id uuid,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  reason text not null,
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'rejected', 'processing', 'completed', 'failed')),
  requested_by uuid not null references users(id),
  reviewed_by uuid references users(id),
  review_note text,
  provider_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger refunds_touch before update on commerce.refunds for each row execute function app.touch_updated_at();

create table commerce.payouts (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.ref_number('PO'),
  vendor_id uuid references vendors(id),
  provider_id uuid,
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'approved', 'processing', 'paid', 'failed', 'cancelled')),
  approved_by uuid references users(id),
  approved_at timestamptz,
  provider_reference text,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((vendor_id is null) <> (provider_id is null))
);
create trigger payouts_touch before update on commerce.payouts for each row execute function app.touch_updated_at();

-- Commission: configurable, inactive until BMTech approves commercial terms.
create table commerce.commission_rules (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('default', 'category', 'vendor')),
  category_id uuid references categories(id),
  vendor_id uuid references vendors(id),
  rate_bps integer not null default 0 check (rate_bps between 0 and 5000),
  fixed_minor bigint not null default 0 check (fixed_minor >= 0),
  currency char(3) not null default 'KES',
  is_active boolean not null default false,
  approved_by uuid references users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((scope = 'category') = (category_id is not null)),
  check ((scope = 'vendor') = (vendor_id is not null)),
  check (not is_active or approved_by is not null)
);
create unique index commission_one_default on commerce.commission_rules(scope) where scope = 'default' and is_active;
