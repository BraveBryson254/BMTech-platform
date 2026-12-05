-- Professional providers, licence verification, services and bookings.

create table professions (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  group_kind text not null check (group_kind in ('healthcare', 'technical', 'business'))
);

-- Which professions need a licence, where, and from whom. Rows seeded from
-- research carry needs_review = true until an admin confirms them.
create table licence_rules (
  id uuid primary key default gen_random_uuid(),
  profession_id uuid not null references professions(id) on delete cascade,
  country char(2) not null references countries(code),
  licence_required boolean not null,
  regulator_name text,
  renewal_months smallint check (renewal_months > 0),
  notes text,
  needs_review boolean not null default true,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  unique (profession_id, country),
  check (not licence_required or regulator_name is not null)
);

create table providers (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('individual', 'organisation')),
  org_type text check (org_type in ('clinic', 'hospital', 'rehabilitation_centre', 'practice', 'company', 'other')),
  owner_user_id uuid not null references users(id),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  display_name text not null,
  legal_name text not null,
  professional_title text,
  profession_id uuid not null references professions(id),
  email citext not null,
  phone text not null,
  country char(2) not null references countries(code),
  city text not null,
  area text,
  bio text not null,
  photo_file_id uuid references files(id),
  registration_number text,
  verification_status text not null default 'unverified' check (verification_status in (
    'unverified', 'pending_verification', 'under_review', 'verified', 'rejected', 'suspended',
    'licence_expired', 'renewal_pending')),
  status_reason text,
  rating_avg numeric(3, 2),
  rating_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'organisation') = (org_type is not null))
);
create trigger providers_touch before update on providers for each row execute function app.touch_updated_at();

create table provider_members (
  provider_id uuid not null references providers(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'staff')),
  primary key (provider_id, user_id)
);
create index provider_members_user_idx on provider_members(user_id);

create function app.my_provider_ids() returns setof uuid
language sql stable security definer set search_path = public, app as $$
  select provider_id from provider_members where user_id = app.uid()
$$;

create table qualifications (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  title text not null,
  institution text not null,
  year_awarded smallint check (year_awarded between 1950 and 2100),
  document_file_id uuid references files(id),
  verified boolean not null default false,
  created_at timestamptz not null default now()
);

create table licences (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  profession_id uuid not null references professions(id),
  country char(2) not null references countries(code),
  regulator_name text not null,
  registration_number text not null,
  issued_on date not null,
  expires_on date not null,
  document_file_id uuid references files(id),
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'verified', 'rejected', 'expired', 'superseded')),
  verified_at timestamptz,
  verified_by uuid references users(id),
  verification_source text,
  evidence_note text,
  evidence_file_id uuid references files(id),
  created_at timestamptz not null default now(),
  check (expires_on > issued_on),
  check (status <> 'verified' or (verified_by is not null and verification_source is not null and evidence_note is not null))
);
create index licences_expiry_idx on licences(status, expires_on);

-- Every verification decision, with who made it and on what evidence.
create table verification_records (
  id bigint generated always as identity primary key,
  subject_type text not null check (subject_type in ('provider', 'licence', 'vendor')),
  subject_id uuid not null,
  from_status text,
  to_status text not null,
  source text,
  evidence text,
  reason text,
  admin_id uuid references users(id),
  created_at timestamptz not null default now()
);
create index verification_subject_idx on verification_records(subject_type, subject_id);

create table service_categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references service_categories(id),
  slug text not null unique,
  name text not null,
  group_kind text not null check (group_kind in ('healthcare', 'professional')),
  profession_id uuid references professions(id),
  sort integer not null default 0,
  is_active boolean not null default true
);

create table services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id),
  category_id uuid not null references service_categories(id),
  name text not null check (length(name) between 3 and 140),
  slug text not null unique,
  description text not null,
  delivery_modes text[] not null check (delivery_modes <@ array['in_person', 'at_customer', 'online', 'hybrid']::text[] and cardinality(delivery_modes) > 0),
  city text,
  price_mode text not null check (price_mode in ('fixed', 'quote', 'both')),
  price_minor bigint check (price_minor >= 0),
  currency char(3) not null default 'KES',
  duration_minutes smallint not null check (duration_minutes between 10 and 600),
  booking_requirements text,
  cancellation_policy text not null,
  regulated boolean not null default false,
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected')),
  approval_note text,
  is_active boolean not null default true,
  rating_avg numeric(3, 2),
  rating_count integer not null default 0,
  search tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'C')
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (price_mode = 'quote' or price_minor is not null)
);
create trigger services_touch before update on services for each row execute function app.touch_updated_at();
create index services_search_idx on services using gin(search);
create index services_listing_idx on services(category_id, approval_status, is_active);

create table service_images (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references services(id) on delete cascade,
  file_id uuid not null references files(id),
  alt text not null,
  sort integer not null default 0
);

-- Weekly opening hours in the provider's local time.
create table availability_rules (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  timezone text not null default 'Africa/Nairobi',
  check (end_time > start_time)
);
create index availability_provider_idx on availability_rules(provider_id, weekday);

create table availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  on_date date not null,
  note text,
  unique (provider_id, on_date)
);

-- Can this provider currently offer regulated services?
create function app.provider_licensed(p uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from providers pr
    join licences l on l.provider_id = pr.id and l.profession_id = pr.profession_id
    where pr.id = p and pr.verification_status = 'verified'
      and l.status = 'verified' and l.expires_on >= current_date
  )
$$;

create function app.provider_listable(p uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from providers pr
    where pr.id = p and pr.verification_status in ('verified', 'renewal_pending')
  )
$$;

create table commerce.service_baskets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references users(id) on delete cascade,
  updated_at timestamptz not null default now()
);

create table commerce.service_basket_items (
  id uuid primary key default gen_random_uuid(),
  basket_id uuid not null references commerce.service_baskets(id) on delete cascade,
  service_id uuid not null references services(id) on delete cascade,
  starts_at timestamptz not null,
  delivery_mode text not null,
  notes text,
  added_at timestamptz not null default now(),
  unique (basket_id, service_id, starts_at)
);

create table commerce.bookings (
  id uuid primary key default gen_random_uuid(),
  number text not null unique default app.ref_number('BK'),
  customer_id uuid not null references users(id),
  provider_id uuid not null references providers(id),
  service_id uuid not null references services(id),
  slot tstzrange not null,
  delivery_mode text not null,
  address jsonb,
  notes text,
  price_minor bigint not null check (price_minor >= 0),
  currency char(3) not null,
  commission_minor bigint not null default 0,
  status text not null default 'held' check (status in (
    'held', 'pending_confirmation', 'confirmed', 'rescheduled', 'completed', 'cancelled',
    'no_show', 'refund_requested', 'refunded', 'expired')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'not_required', 'paid', 'refunded')),
  hold_expires_at timestamptz,
  cancelled_reason text,
  payout_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not isempty(slot)),
  exclude using gist (provider_id with =, slot with &&)
    where (status in ('held', 'pending_confirmation', 'confirmed', 'rescheduled'))
);
create trigger bookings_touch before update on commerce.bookings for each row execute function app.touch_updated_at();
create index bookings_customer_idx on commerce.bookings(customer_id, created_at desc);
create index bookings_provider_idx on commerce.bookings(provider_id, slot);

create table commerce.booking_events (
  id bigint generated always as identity primary key,
  booking_id uuid not null references commerce.bookings(id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_id uuid references users(id),
  note text,
  created_at timestamptz not null default now()
);

alter table commerce.refunds add constraint refunds_booking_fk foreign key (booking_id) references commerce.bookings(id);
alter table commerce.payouts add constraint payouts_provider_fk foreign key (provider_id) references providers(id);
alter table commerce.ledger_entries add constraint ledger_provider_fk foreign key (provider_id) references providers(id);
