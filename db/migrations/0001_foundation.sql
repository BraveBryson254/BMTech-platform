-- Foundation: extensions, schemas, runtime roles and request-context helpers.
--
-- Runtime model: the app connects as the schema owner. Requests made for a
-- person run inside a transaction with `set local role bm_user` (or bm_anon)
-- and `app.user_id` set, so row-level security decides what they can see.
-- Server jobs and webhooks run as the owner (RLS is not forced on owners).

create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists pg_trgm;
create extension if not exists btree_gist;

create schema if not exists app;
create schema if not exists commerce;
create schema if not exists clinical;
create schema if not exists audit;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'bm_anon') then
    create role bm_anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'bm_user') then
    create role bm_user nologin;
  end if;
end $$;

grant bm_anon to current_user;
grant bm_user to current_user;
grant usage on schema public, app, commerce to bm_anon, bm_user;
-- clinical and audit: no grants to request roles at all.

create function app.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Human-friendly, collision-safe reference numbers: PREFIX-YYMMDD-XXXXXX.
create function app.ref_number(prefix text) returns text
language sql volatile as $$
  select prefix || '-' || to_char(now() at time zone 'Africa/Nairobi', 'YYMMDD') || '-' ||
         upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 6))
$$;
