-- Requests for quotation. One customer request can go to several vendors
-- (a group); each vendor answers in its own thread and the customer compares.

create table commerce.quote_groups (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.ref_number('RFQ'),
  customer_id uuid not null references users(id),
  product_id uuid references products(id),
  category_id uuid references categories(id),
  title text not null,
  requirements text not null check (length(requirements) between 10 and 5000),
  preferred_contact text not null check (preferred_contact in ('email', 'phone', 'whatsapp')),
  has_health_data boolean not null default false,
  status text not null default 'open' check (status in ('open', 'accepted', 'closed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger quote_groups_touch before update on commerce.quote_groups for each row execute function app.touch_updated_at();

create table commerce.quote_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references commerce.quote_groups(id) on delete cascade,
  vendor_id uuid not null references vendors(id),
  status text not null default 'submitted' check (status in (
    'submitted', 'quoted', 'clarification_requested', 'declined', 'accepted', 'rejected', 'expired', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (group_id, vendor_id)
);
create trigger quote_requests_touch before update on commerce.quote_requests for each row execute function app.touch_updated_at();
create index quote_requests_vendor_idx on commerce.quote_requests(vendor_id, status);

create table commerce.quotes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references commerce.quote_requests(id) on delete cascade,
  vendor_id uuid not null references vendors(id),
  version smallint not null,
  amount_minor bigint not null check (amount_minor > 0),
  delivery_minor bigint not null default 0 check (delivery_minor >= 0),
  currency char(3) not null,
  valid_until timestamptz not null,
  lead_time_days smallint not null check (lead_time_days >= 0),
  notes text not null,
  status text not null default 'active'
    check (status in ('active', 'superseded', 'accepted', 'rejected', 'expired', 'withdrawn')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now(),
  unique (request_id, version)
);
create unique index quotes_one_active on commerce.quotes(request_id) where status = 'active';

create table commerce.quote_messages (
  id bigint generated always as identity primary key,
  request_id uuid not null references commerce.quote_requests(id) on delete cascade,
  author_id uuid not null references users(id),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);

alter table commerce.orders
  add constraint orders_quote_fk foreign key (quote_id) references commerce.quotes(id);

-- Health data for quotations. Request roles have no grants on this schema;
-- access goes only through server code that checks the viewer and logs it.
create table clinical.quote_measurements (
  group_id uuid primary key references commerce.quote_groups(id) on delete cascade,
  data_encrypted bytea not null,
  created_at timestamptz not null default now()
);

create table clinical.documents (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references commerce.quote_groups(id) on delete cascade,
  file_id uuid not null references files(id),
  label text not null,
  uploaded_by uuid not null references users(id),
  delete_after timestamptz not null,
  created_at timestamptz not null default now()
);

create table clinical.access_log (
  id bigint generated always as identity primary key,
  document_id uuid,
  group_id uuid not null,
  user_id uuid not null,
  action text not null check (action in ('view_measurements', 'download_document', 'purge')),
  created_at timestamptz not null default now()
);
create trigger clinical_log_no_change before update or delete on clinical.access_log
  for each row execute function audit.refuse_change();
