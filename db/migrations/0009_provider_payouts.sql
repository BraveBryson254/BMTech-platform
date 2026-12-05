-- Phase 7: providers are paid out like vendors, and their monetisation is configurable (off by default).

create table provider_payout_accounts (
  provider_id uuid primary key references providers(id) on delete cascade,
  method text not null check (method in ('mpesa', 'bank')),
  account_name text not null,
  masked_number text not null,
  bank_code text,
  details_encrypted bytea not null,
  provider_recipient_code text,
  updated_at timestamptz not null default now()
);
alter table provider_payout_accounts enable row level security; -- server code only, like vendor_payout_accounts

-- Which booking a refund or payout belongs to is already on refunds/bookings; index the payout link.
create index bookings_payout_idx on commerce.bookings(payout_id) where payout_id is not null;
create index bookings_hold_idx on commerce.bookings(status, hold_expires_at) where status = 'held';

insert into settings (key, value, description) values
  ('providers.commission_bps', '0', 'Platform share of paid bookings, in basis points. 0 until BMTech approves provider monetisation.'),
  ('payouts.hold_days_after_service', '3', 'Days after a completed booking before the provider share is payable')
on conflict (key) do nothing;
