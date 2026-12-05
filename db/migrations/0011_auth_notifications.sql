-- Password reset and email verification; notification preferences, consent, dedupe and delivery details.

alter table users add column email_verified_at timestamptz;

-- Single-use tokens. Only a SHA-256 of the token is stored.
create table auth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('password_reset', 'email_verify')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index auth_tokens_user_idx on auth_tokens(user_id, purpose);
alter table auth_tokens enable row level security; -- server code only

alter table notifications
  add column category text not null default 'account',
  add column dedupe_key text,
  add column sensitive boolean not null default false,
  add column provider_message_id text,
  add column to_address text;
create unique index notifications_dedupe on notifications(user_id, channel, dedupe_key) where dedupe_key is not null;

-- Per-user choice per category and outbound channel. No row = the category's default.
create table notification_preferences (
  user_id uuid not null references users(id) on delete cascade,
  category text not null,
  channel text not null check (channel in ('email', 'sms', 'whatsapp')),
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, category, channel)
);
alter table notification_preferences enable row level security;
create policy notification_preferences_own on notification_preferences for all to bm_user
  using (user_id = app.uid()) with check (user_id = app.uid());

-- Opt-in record for SMS and WhatsApp (WhatsApp requires it). Withdrawal keeps the row.
create table channel_consents (
  user_id uuid not null references users(id) on delete cascade,
  channel text not null check (channel in ('sms', 'whatsapp')),
  phone text not null,
  granted_at timestamptz not null default now(),
  source text not null,
  withdrawn_at timestamptz,
  primary key (user_id, channel)
);
alter table channel_consents enable row level security;
create policy channel_consents_own on channel_consents for select to bm_user using (user_id = app.uid());

insert into settings (key, value, description) values
  ('notifications.max_per_hour', '20', 'Most outbound messages one person can receive per channel per hour; extras wait'),
  ('notifications.whatsapp_templates', '{}', 'Approved WhatsApp template per BMTech template, e.g. {"order.paid": {"name": "order_update", "language": "en"}}'),
  ('notifications.sms_sender_id', '""', 'Registered Africa''s Talking sender ID or short code; empty uses the account default')
on conflict (key) do nothing;
