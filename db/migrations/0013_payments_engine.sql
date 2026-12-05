-- Commission engine (category-based with overrides and effective dates), payment routing, ledger accounts,
-- disputes, vendor recoveries, weekly settlement.

-- ── Commission ───────────────────────────────────────────────────────────────
alter table commerce.commission_rules
  add column service_category_id uuid references service_categories(id),
  add column provider_id uuid references providers(id),
  add column effective_from timestamptz not null default now(),
  add column effective_to timestamptz,
  add column proposal_source text,
  drop constraint commission_rules_scope_check,
  add constraint commission_rules_scope_check check (scope in ('default', 'category', 'vendor', 'service_category', 'provider', 'quotation')),
  add constraint commission_service_category_target check ((scope = 'service_category') = (service_category_id is not null)),
  add constraint commission_provider_target check ((scope = 'provider') = (provider_id is not null)),
  add constraint commission_window check (effective_to is null or effective_to > effective_from);
drop index if exists commerce.commission_one_default;

-- Rate and rule used are stored on every line, so a later rate change never alters history.
alter table commerce.order_items
  add column commission_minor bigint not null default 0,
  add column commission_bps integer,
  add column commission_rule_id uuid references commerce.commission_rules(id);
alter table commerce.bookings
  add column commission_bps integer,
  add column commission_rule_id uuid references commerce.commission_rules(id);

-- Proposed launch rates (master prompt Part 3.4) are loaded by db/seed/0001_reference.sql, after the categories exist.
insert into commerce.commission_rules (scope, rate_bps, note, proposal_source)
values ('quotation', 1000, 'Custom quotations: proposed rate, pending validation', 'master-prompt-3.4');

-- The old single provider setting is replaced by service-category and provider rules.
delete from settings where key = 'providers.commission_bps';

-- ── Routing ──────────────────────────────────────────────────────────────────
alter table commerce.payment_intents
  add column route text not null default 'controlled' check (route in ('platform', 'controlled', 'split')),
  add column split jsonb;
update commerce.payment_intents set route = 'platform' where purpose = 'subscription';

alter table vendor_payout_accounts add column paystack_subaccount_code text;
alter table commerce.vendor_orders
  add column settled_via text not null default 'payout' check (settled_via in ('payout', 'split')),
  add column customer_accepted_at timestamptz;

insert into settings (key, value, description) values
  ('payments.split_enabled', 'false', 'Paystack split payments for eligible fixed-price orders. Needs Paystack approval and vendor subaccounts.'),
  ('payments.controlled_settlement_approved', 'false', 'BMTech collects and settles later (custom items, quotations, bookings). Needs legal and Paystack confirmation before live use; test keys always work.'),
  ('payments.routes', '{"order_fixed": "split", "order_quote": "controlled", "booking": "controlled"}', 'Preferred route per transaction type; split falls back to controlled when not possible'),
  ('payouts.live_enabled', 'false', 'Send real transfers when a payout is approved. Off: approval is recorded and nothing is sent (test keys always send to the sandbox).'),
  ('payouts.frequency', '"weekly"', 'How often settlements are built: daily or weekly'),
  ('payouts.weekday', '1', 'Day settlements are built when weekly (0 Sunday … 6 Saturday, Nairobi time)'),
  ('payouts.min_minor', '100000', 'Smallest payout, in minor units (100000 = KES 1,000). Smaller balances roll over.')
on conflict (key) do nothing;

-- ── Ledger ───────────────────────────────────────────────────────────────────
alter table commerce.ledger_entries
  drop constraint ledger_entries_account_check,
  add constraint ledger_entries_account_check check (account in (
    'provider_clearing', 'vendor_payable', 'provider_payable', 'platform_commission', 'subscription_revenue', 'payment_fees',
    'refunds_payable', 'payouts', 'delivery_income', 'discounts', 'tax_payable', 'chargebacks', 'adjustments')),
  add column status text not null default 'posted' check (status in ('posted')),
  add column created_by uuid references users(id),
  add column reverses_txn uuid;
create index ledger_reverses_idx on commerce.ledger_entries(reverses_txn) where reverses_txn is not null;

-- ── Disputes and chargebacks ─────────────────────────────────────────────────
create table commerce.disputes (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.ref_number('DP'),
  payment_intent_id uuid references commerce.payment_intents(id),
  order_id uuid references commerce.orders(id),
  vendor_order_id uuid references commerce.vendor_orders(id),
  booking_id uuid references commerce.bookings(id),
  source text not null check (source in ('provider', 'customer', 'admin')),
  provider_reference text,
  amount_minor bigint check (amount_minor >= 0),
  currency char(3),
  reason text not null,
  status text not null default 'open' check (status in ('open', 'under_review', 'won', 'lost', 'closed')),
  resolution_note text,
  opened_by uuid references users(id),
  resolved_by uuid references users(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index disputes_provider_ref on commerce.disputes(provider_reference) where provider_reference is not null;
create trigger disputes_touch before update on commerce.disputes for each row execute function app.touch_updated_at();
alter table commerce.disputes enable row level security; -- server code only

-- Money a vendor owes back (e.g. a refund on a split payment, a lost chargeback after payout). Deducted from the next payout.
create table commerce.recoveries (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid references vendors(id),
  provider_id uuid references providers(id),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  reason text not null,
  refund_id uuid references commerce.refunds(id),
  dispute_id uuid references commerce.disputes(id),
  applied_payout_id uuid references commerce.payouts(id),
  created_at timestamptz not null default now(),
  check ((vendor_id is null) <> (provider_id is null))
);
alter table commerce.recoveries enable row level security;
alter table commerce.payouts add column recovered_minor bigint not null default 0;

-- Partial refunds: what each completed refund took back from the vendor or provider and from commission.
alter table commerce.refunds
  add column net_reversed_minor bigint,
  add column commission_reversed_minor bigint;
-- Earlier full refunds reversed everything.
update commerce.refunds f set net_reversed_minor = vo.vendor_net_minor, commission_reversed_minor = vo.commission_minor
  from commerce.vendor_orders vo where vo.id = f.vendor_order_id and f.status = 'completed';
update commerce.refunds f set net_reversed_minor = b.price_minor - b.commission_minor, commission_reversed_minor = b.commission_minor
  from commerce.bookings b where b.id = f.booking_id and f.status = 'completed';
alter table commerce.bookings drop constraint bookings_payment_status_check,
  add constraint bookings_payment_status_check check (payment_status in ('unpaid', 'not_required', 'paid', 'partially_refunded', 'refunded'));
