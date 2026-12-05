-- Subscriptions for providers as well as vendors; future tiers; history. Exchange-rate engine.

-- ── Subscriptions ────────────────────────────────────────────────────────────
alter table commerce.subscription_plans
  add column tier text not null default 'standard' check (tier in ('standard', 'basic', 'professional', 'premium')),
  add column description text,
  add column benefits jsonb not null default '[]',
  alter column price_minor drop not null,
  add constraint plans_priced_when_active check (not is_active or price_minor is not null);

-- Approved launch decision: providers pay the same single plan as vendors.
insert into commerce.subscription_plans (code, name, audience, price_minor, currency, interval_months, tier)
values ('provider-monthly', 'Professional provider subscription', 'provider', 1000, 'USD', 1, 'standard')
on conflict (code) do nothing;
-- Future tiers: inactive and unpriced until BMTech approves pricing and benefits.
insert into commerce.subscription_plans (code, name, audience, price_minor, currency, interval_months, tier, is_active)
select a || '-' || t, initcap(t) || ' ' || a || ' plan', a, null, 'USD', 1, t, false
  from unnest(array['vendor', 'provider']) a, unnest(array['basic', 'professional', 'premium']) t
on conflict (code) do nothing;

alter table commerce.subscriptions
  alter column vendor_id drop not null,
  add column provider_id uuid unique references providers(id),
  add constraint subscriptions_one_subject check ((vendor_id is null) <> (provider_id is null));
alter table commerce.subscription_invoices
  alter column vendor_id drop not null,
  add column provider_id uuid references providers(id),
  add column fx_source text,
  add column fx_rate_at timestamptz,
  add constraint invoices_one_subject check ((vendor_id is null) <> (provider_id is null));

alter table providers add column subscription_exempt boolean not null default false;

-- Every status change, automatically.
create table commerce.subscription_events (
  id bigint generated always as identity primary key,
  subscription_id uuid not null references commerce.subscriptions(id),
  from_status text,
  to_status text not null,
  period_end timestamptz,
  created_at timestamptz not null default now()
);
alter table commerce.subscription_events enable row level security;
create policy subscription_events_member on commerce.subscription_events for select to bm_user using (
  subscription_id in (select id from commerce.subscriptions));
grant select on commerce.subscription_events to bm_user;

create function commerce.log_subscription_status() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into commerce.subscription_events (subscription_id, from_status, to_status, period_end)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status, new.current_period_end);
  end if;
  return new;
end $$;
create trigger subscriptions_history after insert or update on commerce.subscriptions
  for each row execute function commerce.log_subscription_status();

drop policy subscriptions_member on commerce.subscriptions;
create policy subscriptions_member on commerce.subscriptions for select to bm_user using (
  vendor_id in (select app.my_vendor_ids()) or provider_id in (select app.my_provider_ids()));

-- Provider listing needs a paid-up subscription (active, or in grace), unless exempt or switched off at launch.
create function app.provider_subscribed(p uuid) returns boolean
language sql stable security definer set search_path = public, app, commerce as $$
  select exists (
    select 1 from providers pr left join commerce.subscriptions s on s.provider_id = pr.id
    where pr.id = p and (
      pr.subscription_exempt
      or coalesce((select (value)::boolean from settings where key = 'subscriptions.providers_required'), true) = false
      or (s.status = 'active' and s.current_period_end > now())
      or (s.status = 'grace_period' and s.grace_until > now())))
$$;

create or replace function app.provider_listable(p uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from providers pr
    where pr.id = p and pr.verification_status in ('verified', 'renewal_pending') and app.provider_subscribed(pr.id)
  )
$$;

-- Every existing provider gets a subscription awaiting first payment.
insert into commerce.subscriptions (provider_id, plan_id)
select pr.id, (select id from commerce.subscription_plans where code = 'provider-monthly') from providers pr
on conflict do nothing;

insert into settings (key, value, description) values
  ('subscriptions.providers_required', 'true', 'Providers must hold a paid-up subscription to be listed (approved: $10/month)'),
  ('subscriptions.renew_window_days', '10', 'Days before the period ends when renewal can be paid')
on conflict (key) do nothing;

-- ── Exchange rates ───────────────────────────────────────────────────────────
-- fx_rates keeps the manual override per pair (active until switched off); history keeps every rate ever seen.
alter table fx_rates
  add column is_active boolean not null default true,
  add column note text;

create table fx_rate_history (
  id bigint generated always as identity primary key,
  base char(3) not null,
  quote char(3) not null,
  rate numeric(18, 8) not null check (rate > 0),
  source text not null,                      -- 'manual' or 'api:<provider>'
  rate_time timestamptz not null,            -- when the source says the rate applies
  recorded_at timestamptz not null default now(),
  set_by uuid references users(id),
  note text
);
create index fx_history_pair_idx on fx_rate_history(base, quote, recorded_at desc);
create trigger fx_history_no_change before update or delete on fx_rate_history
  for each row execute function audit.refuse_change();
alter table fx_rate_history enable row level security; -- server code only

insert into fx_rate_history (base, quote, rate, source, rate_time, set_by, note)
select base, quote, rate, 'manual', set_at, set_by, 'Carried over from the manual rate table' from fx_rates;

insert into settings (key, value, description) values
  ('fx.provider', '"manual"', 'Where automatic rates come from: manual (none), exchangerate_api (needs EXCHANGERATE_API_KEY) or open_er_api'),
  ('fx.pairs', '["USD/KES"]', 'Pairs fetched automatically'),
  ('fx.margin_bps', '0', 'Added to converted charges to cover conversion cost, in basis points'),
  ('fx.max_age_hours', '36', 'An automatic rate older than this is stale'),
  ('fx.fallback', '"last_known"', 'When no fresh rate exists: last_known (use the newest recorded rate) or block (refuse to convert)'),
  ('currency.display', '"KES"', 'Currency prices are shown in'),
  ('currency.checkout', '"KES"', 'Currency customers are charged in'),
  ('currency.processing', '"KES"', 'Currency sent to the payment provider'),
  ('currency.settlement', '"KES"', 'Currency vendors and providers are paid in')
on conflict (key) do nothing;
