-- Reviews, notifications, support, homepage merchandising.

create table reviews (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('product', 'service')),
  product_id uuid references products(id) on delete cascade,
  service_id uuid references services(id) on delete cascade,
  author_id uuid not null references users(id),
  order_item_id uuid references commerce.order_items(id),
  booking_id uuid references commerce.bookings(id),
  rating smallint not null check (rating between 1 and 5),
  body text check (length(body) <= 2000),
  status text not null default 'published' check (status in ('published', 'hidden')),
  created_at timestamptz not null default now(),
  check ((kind = 'product') = (product_id is not null and order_item_id is not null)),
  check ((kind = 'service') = (service_id is not null and booking_id is not null))
);
create unique index reviews_one_per_purchase on reviews(author_id, coalesce(order_item_id, booking_id));

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  channel text not null check (channel in ('in_app', 'email', 'sms', 'whatsapp')),
  template text not null,
  title text not null,
  body text not null,
  link text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts smallint not null default 0,
  last_error text,
  read_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on notifications(user_id, created_at desc);
create index notifications_pending_idx on notifications(status, created_at) where status = 'pending';

create table support_tickets (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.ref_number('TK'),
  user_id uuid not null references users(id),
  topic text not null check (topic in ('order', 'booking', 'quotation', 'payment', 'account', 'vendor', 'provider', 'complaint', 'other')),
  subject text not null,
  ref_number text,
  status text not null default 'open' check (status in ('open', 'awaiting_customer', 'resolved', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger tickets_touch before update on support_tickets for each row execute function app.touch_updated_at();

create table ticket_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references support_tickets(id) on delete cascade,
  author_id uuid not null references users(id),
  is_staff boolean not null default false,
  body text not null check (length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);

create table banners (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text,
  link text not null,
  image_file_id uuid references files(id),
  sort integer not null default 0,
  is_active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz
);

create table featured_items (
  kind text not null check (kind in ('product', 'store', 'provider', 'service')),
  ref_id uuid not null,
  sort integer not null default 0,
  primary key (kind, ref_id)
);
