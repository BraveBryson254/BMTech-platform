-- Identity, roles, permissions, files, platform configuration and audit.

create table users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  phone text,
  full_name text not null check (length(full_name) between 2 and 120),
  password_hash text not null,
  country char(2) not null default 'KE',
  status text not null default 'active' check (status in ('active', 'suspended', 'deleted')),
  status_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create trigger users_touch before update on users for each row execute function app.touch_updated_at();

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now()
);
create index sessions_user_idx on sessions(user_id);
create index sessions_expiry_idx on sessions(expires_at);

-- Admin roles and the permissions each one carries.
create table permissions (
  code text primary key,
  description text not null
);
create table roles (
  code text primary key,
  name text not null,
  description text not null
);
create table role_permissions (
  role_code text not null references roles(code) on delete cascade,
  permission_code text not null references permissions(code) on delete cascade,
  primary key (role_code, permission_code)
);
create table admin_roles (
  user_id uuid not null references users(id) on delete cascade,
  role_code text not null references roles(code),
  granted_by uuid references users(id),
  granted_at timestamptz not null default now(),
  primary key (user_id, role_code)
);

create function app.has_perm(perm text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from admin_roles ar
    join role_permissions rp on rp.role_code = ar.role_code
    join users u on u.id = ar.user_id and u.status = 'active'
    where ar.user_id = app.uid() and rp.permission_code = perm
  )
$$;

create table customer_profiles (
  user_id uuid primary key references users(id) on delete cascade,
  marketing_opt_in boolean not null default false,
  created_at timestamptz not null default now()
);

create table addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  label text,
  recipient text not null,
  phone text not null,
  line1 text not null,
  line2 text,
  city text not null,
  region text,
  postal_code text,
  country char(2) not null default 'KE',
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index addresses_user_idx on addresses(user_id);

-- Uploaded files. Public files are product/store/service imagery; private files
-- (identity, licences, health documents) are encrypted at rest and only ever
-- served through an authorised route, never a public URL.
create table files (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references users(id) on delete set null,
  bucket text not null check (bucket in ('public', 'private')),
  storage_key text not null unique,
  purpose text not null,
  mime text not null,
  size_bytes integer not null check (size_bytes > 0),
  sha256 text not null,
  width integer,
  height integer,
  encrypted boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (bucket = 'public' or encrypted)
);
create index files_owner_idx on files(owner_user_id);

create table countries (
  code char(2) primary key,
  name text not null,
  currency char(3) not null,
  is_active boolean not null default false
);

create table settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

-- Exchange rates are entered by finance admins; nothing is assumed.
create table fx_rates (
  base char(3) not null,
  quote char(3) not null,
  rate numeric(18, 8) not null check (rate > 0),
  set_by uuid references users(id),
  set_at timestamptz not null default now(),
  primary key (base, quote)
);

create table rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);

-- Append-only audit log of sensitive actions.
create table audit.events (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_kind text not null default 'admin' check (actor_kind in ('admin', 'user', 'system')),
  action text not null,
  target_type text not null,
  target_id text,
  before jsonb,
  after jsonb,
  reason text,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now()
);
create index audit_target_idx on audit.events(target_type, target_id);
create index audit_actor_idx on audit.events(actor_id, created_at desc);

create function audit.refuse_change() returns trigger
language plpgsql as $$
begin
  raise exception 'audit events are append-only';
end $$;
create trigger audit_no_update before update or delete on audit.events
  for each row execute function audit.refuse_change();
create trigger audit_no_truncate before truncate on audit.events
  for each statement execute function audit.refuse_change();
