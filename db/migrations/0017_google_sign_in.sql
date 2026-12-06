-- Sign-in identities from outside providers (Google). One row per provider account,
-- linked to exactly one BMTech user. Server code only: no grants to request roles.
create table user_identities (
  provider text not null check (provider in ('google')),
  subject text not null check (length(subject) between 1 and 255),
  user_id uuid not null references users(id) on delete cascade,
  email citext not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  primary key (provider, subject)
);
create index user_identities_user_idx on user_identities(user_id);
alter table user_identities enable row level security;
