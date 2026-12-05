-- Service reviews with moderation, booking rescheduling, and verification lifecycle additions.

-- ── Reviews ─────────────────────────────────────────────────────────────────
alter table reviews
  drop constraint reviews_status_check,
  add constraint reviews_status_check check (status in ('pending', 'published', 'hidden', 'removed')),
  add column provider_id uuid references providers(id),
  add column moderated_by uuid references users(id),
  add column moderated_at timestamptz,
  add column moderation_note text,
  add column updated_at timestamptz not null default now();
update reviews r set provider_id = s.provider_id from services s where s.id = r.service_id and r.kind = 'service';
alter table reviews add constraint reviews_service_provider check ((kind = 'service') = (provider_id is not null));
create unique index reviews_one_per_booking on reviews(booking_id) where booking_id is not null;
create index reviews_provider_idx on reviews(provider_id, status, created_at desc) where provider_id is not null;
create trigger reviews_touch before update on reviews for each row execute function app.touch_updated_at();

create table review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references reviews(id) on delete cascade,
  reporter_id uuid not null references users(id),
  reason text not null check (reason in ('abusive', 'false', 'private_information', 'spam', 'other')),
  detail text check (length(detail) <= 1000),
  status text not null default 'open' check (status in ('open', 'upheld', 'dismissed')),
  decided_by uuid references users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (review_id, reporter_id)
);
alter table review_reports enable row level security;

-- Averages count published reviews only, and are kept current by the database itself.
create function app.refresh_ratings() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r record;
begin
  for r in select * from (values (coalesce(new.product_id, old.product_id), coalesce(new.service_id, old.service_id), coalesce(new.provider_id, old.provider_id))) v(product_id, service_id, provider_id) loop
    if r.product_id is not null then
      update products p set rating_avg = x.a, rating_count = x.n
        from (select round(avg(rating), 2) a, count(*)::int n from reviews where product_id = r.product_id and status = 'published') x where p.id = r.product_id;
    end if;
    if r.service_id is not null then
      update services s set rating_avg = x.a, rating_count = x.n
        from (select round(avg(rating), 2) a, count(*)::int n from reviews where service_id = r.service_id and status = 'published') x where s.id = r.service_id;
    end if;
    if r.provider_id is not null then
      update providers p set rating_avg = x.a, rating_count = x.n
        from (select round(avg(rating), 2) a, count(*)::int n from reviews where provider_id = r.provider_id and status = 'published') x where p.id = r.provider_id;
    end if;
  end loop;
  return null;
end $$;
create trigger reviews_refresh_ratings after insert or update of status, rating or delete on reviews for each row execute function app.refresh_ratings();

-- Public visibility stays "published only" (policy reviews_public from 0008).
grant select (provider_id) on reviews to bm_anon, bm_user;

insert into settings (key, value, description) values
  ('reviews.moderation', '"post"', 'post: reviews appear at once and can be hidden; pre: an admin publishes each review first'),
  ('reviews.window_days', '90', 'Days after a completed booking during which the customer can review it'),
  ('reviews.show_on_profiles', 'true', 'Show service reviews and averages on provider profiles'),
  ('bookings.reschedule_min_hours', '24', 'A reschedule must be requested at least this many hours before the booked time'),
  ('bookings.reschedule_max', '2', 'Most accepted reschedules per booking'),
  ('bookings.reschedule_response_hours', '48', 'Hours the other side has to answer a reschedule request before it lapses')
on conflict (key) do nothing;

-- ── Rescheduling ─────────────────────────────────────────────────────────────
create table commerce.booking_reschedules (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references commerce.bookings(id) on delete cascade,
  initiator text not null check (initiator in ('customer', 'provider')),
  requested_by uuid not null references users(id),
  from_slot tstzrange not null,
  to_slot tstzrange not null,
  reason text not null check (length(reason) between 5 and 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'lapsed')),
  respond_by timestamptz not null,
  decided_by uuid references users(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create unique index booking_reschedules_one_open on commerce.booking_reschedules(booking_id) where status = 'pending';
alter table commerce.booking_reschedules enable row level security;
create policy booking_reschedules_party on commerce.booking_reschedules for select to bm_user using (
  exists (select 1 from commerce.bookings b where b.id = booking_id and (b.customer_id = app.uid() or b.provider_id in (select app.my_provider_ids()))));
grant select on commerce.booking_reschedules to bm_user;
alter table commerce.bookings add column reschedule_count smallint not null default 0;

-- ── Verification ─────────────────────────────────────────────────────────────
alter table licences
  add column specialty text check (length(specialty) <= 120),
  add column licence_number text check (length(licence_number) <= 60),
  drop constraint licences_status_check,
  add constraint licences_status_check check (status in ('submitted', 'under_review', 'verified', 'rejected', 'expired', 'superseded', 'revoked'));

alter table vendor_documents
  add column expires_on date,
  add column reminded_at timestamptz;
alter table vendors add column documents_expired_at timestamptz;

-- Researched lead, not a confirmation: kept in notes so the regulator stays "To be confirmed by admin".
update licence_rules r set notes = 'Research lead (to verify): the Kenya Health Professions Oversight Authority (KHPOA) has been reported as registering and licensing orthopaedic technologists. Confirm with the authority before naming it as the regulator.'
  from professions p where p.id = r.profession_id and p.slug = 'orthotist-prosthetist' and r.country = 'KE' and r.regulator_name = 'To be confirmed by admin';

insert into permissions (code, description) values ('reviews.moderate', 'Publish, hide and remove reviews; decide review reports') on conflict (code) do nothing;
insert into role_permissions (role_code, permission_code)
select r, 'reviews.moderate' from unnest(array['super_admin', 'operations']) r where exists (select 1 from roles where code = r)
on conflict do nothing;
