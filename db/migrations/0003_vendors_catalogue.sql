-- Vendors, stores and the product catalogue.

create table vendors (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references users(id),
  seller_type text not null check (seller_type in ('individual', 'business')),
  legal_name text not null,
  trading_name text not null,
  email citext not null,
  phone text not null,
  country char(2) not null references countries(code),
  address jsonb not null,
  description text not null,
  registration_number text,
  tax_pin text,
  status text not null default 'pending_review'
    check (status in ('pending_review', 'changes_requested', 'approved', 'rejected', 'suspended')),
  status_reason text,
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  -- BMTech's own store sells without a subscription; set only by a super admin.
  subscription_exempt boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (seller_type = 'individual' or registration_number is not null)
);
create trigger vendors_touch before update on vendors for each row execute function app.touch_updated_at();

create table vendor_members (
  vendor_id uuid not null references vendors(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (vendor_id, user_id)
);
create index vendor_members_user_idx on vendor_members(user_id);

create function app.my_vendor_ids() returns setof uuid
language sql stable security definer set search_path = public, app as $$
  select vendor_id from vendor_members where user_id = app.uid()
$$;

create table vendor_documents (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id) on delete cascade,
  kind text not null check (kind in ('identity', 'business_registration', 'tax', 'other')),
  file_id uuid not null references files(id),
  created_at timestamptz not null default now()
);

-- Payout destination. Only a masked number is kept in clear; full details are
-- encrypted by the app and the provider recipient code is what payouts use.
create table vendor_payout_accounts (
  vendor_id uuid primary key references vendors(id) on delete cascade,
  method text not null check (method in ('mpesa', 'bank')),
  account_name text not null,
  masked_number text not null,
  bank_code text,
  details_encrypted bytea not null,
  provider_recipient_code text,
  updated_at timestamptz not null default now()
);

create table stores (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null unique references vendors(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  description text not null,
  logo_file_id uuid references files(id),
  cover_file_id uuid references files(id),
  contact_email citext,
  contact_phone text,
  return_policy text,
  shipping_policy text,
  delivery_fee_minor bigint not null default 0 check (delivery_fee_minor >= 0),
  currency char(3) not null default 'KES',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger stores_touch before update on stores for each row execute function app.touch_updated_at();

create table categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references categories(id) on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  description text,
  image_file_id uuid references files(id),
  sort integer not null default 0,
  is_active boolean not null default true,
  is_healthcare boolean not null default false,
  created_at timestamptz not null default now()
);
create index categories_parent_idx on categories(parent_id, sort);

-- Category-specific attribute schemas. Descendant categories inherit them.
create table attribute_definitions (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  label text not null,
  type text not null check (type in ('text', 'number', 'boolean', 'enum', 'multi_enum')),
  options jsonb,
  unit text,
  is_filterable boolean not null default false,
  is_required boolean not null default false,
  sort integer not null default 0,
  unique (category_id, key),
  check (type not in ('enum', 'multi_enum') or jsonb_typeof(options) = 'array')
);

create table brands (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null unique,
  is_active boolean not null default true
);

create table products (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references vendors(id),
  store_id uuid not null references stores(id),
  category_id uuid not null references categories(id),
  brand_id uuid references brands(id),
  manufacturer text,
  model text,
  name text not null check (length(name) between 3 and 160),
  slug text not null unique,
  sku text not null,
  short_description text not null,
  description text not null,
  specifications jsonb not null default '[]'::jsonb,
  attributes jsonb not null default '{}'::jsonb,
  selling_mode text not null default 'fixed' check (selling_mode in ('fixed', 'quote', 'both')),
  currency char(3) not null default 'KES',
  weight_grams integer check (weight_grams > 0),
  requires_fitting boolean not null default false,
  delivery_days_min smallint check (delivery_days_min >= 0),
  delivery_days_max smallint check (delivery_days_max >= delivery_days_min),
  returnable boolean not null default false,
  return_window_days smallint check (return_window_days > 0),
  approval_status text not null default 'draft'
    check (approval_status in ('draft', 'pending', 'approved', 'rejected', 'changes_requested')),
  approval_note text,
  publication_status text not null default 'unpublished'
    check (publication_status in ('unpublished', 'published', 'archived')),
  is_featured boolean not null default false,
  sales_count integer not null default 0,
  view_count integer not null default 0,
  rating_avg numeric(3, 2),
  rating_count integer not null default 0,
  search tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(sku, '') || ' ' || coalesce(manufacturer, '') || ' ' || coalesce(model, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(short_description, '')), 'C') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'D')
  ) stored,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (vendor_id, sku),
  check (returnable = false or return_window_days is not null)
);
create trigger products_touch before update on products for each row execute function app.touch_updated_at();
create index products_search_idx on products using gin(search);
create index products_name_trgm_idx on products using gin(name gin_trgm_ops);
create index products_attrs_idx on products using gin(attributes jsonb_path_ops);
create index products_listing_idx on products(category_id, publication_status, approval_status);
create index products_vendor_idx on products(vendor_id);

create table product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  sku text not null,
  name text not null default 'Standard',
  options jsonb not null default '{}'::jsonb,
  price_minor bigint check (price_minor >= 0),
  compare_at_minor bigint check (compare_at_minor >= 0),
  stock integer not null default 0 check (stock >= 0),
  track_stock boolean not null default true,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (product_id, sku),
  check (compare_at_minor is null or price_minor is null or compare_at_minor > price_minor)
);
create unique index variants_one_default on product_variants(product_id) where is_default;

create table inventory_movements (
  id bigint generated always as identity primary key,
  variant_id uuid not null references product_variants(id) on delete cascade,
  delta integer not null,
  reason text not null check (reason in ('adjustment', 'order_reserved', 'order_released', 'return')),
  ref_id uuid,
  actor_id uuid references users(id),
  created_at timestamptz not null default now()
);
create index inventory_variant_idx on inventory_movements(variant_id, created_at desc);

create table product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  file_id uuid not null references files(id),
  alt text not null,
  sort integer not null default 0,
  is_primary boolean not null default false,
  moderation text not null default 'approved' check (moderation in ('approved', 'removed')),
  created_at timestamptz not null default now()
);
create unique index product_images_one_primary on product_images(product_id) where is_primary;
create index product_images_order_idx on product_images(product_id, sort);

create table recently_viewed (
  user_id uuid not null references users(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
