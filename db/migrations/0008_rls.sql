-- Row-level security for request roles (bm_anon, bm_user).
-- Status changes, money and verification go through server functions that run
-- as the owner and check permissions explicitly; request roles get only the
-- column privileges they need for ordinary edits.

-- Public visibility rules.
create function app.product_visible(p products) returns boolean
language sql stable as $$
  select p.publication_status = 'published' and p.approval_status = 'approved'
     and app.vendor_can_sell(p.vendor_id)
$$;

create function app.service_visible(s services) returns boolean
language sql stable as $$
  select s.is_active and s.approval_status = 'approved'
     and app.provider_listable(s.provider_id)
     and (not s.regulated or app.provider_licensed(s.provider_id))
$$;

-- Catalogue reference data: readable by everyone.
do $$
declare t text;
begin
  foreach t in array array['categories', 'attribute_definitions', 'brands', 'countries',
                           'professions', 'service_categories', 'banners', 'featured_items'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select to bm_anon, bm_user using (true)', t || '_read', t);
    execute format('grant select on %I to bm_anon, bm_user', t);
  end loop;
end $$;

alter table files enable row level security;
create policy files_public_read on files for select to bm_anon, bm_user
  using (bucket = 'public' and deleted_at is null);
create policy files_own_read on files for select to bm_user using (owner_user_id = app.uid());
grant select on files to bm_anon, bm_user;

-- Users see only themselves.
alter table users enable row level security;
create policy users_self on users for select to bm_user using (id = app.uid());
create policy users_self_update on users for update to bm_user using (id = app.uid()) with check (id = app.uid());
grant select (id, email, phone, full_name, country, status, created_at) on users to bm_user;
grant update (phone, full_name, country) on users to bm_user;

alter table addresses enable row level security;
create policy addresses_own on addresses for all to bm_user using (user_id = app.uid()) with check (user_id = app.uid());
grant select, insert, update, delete on addresses to bm_user;

alter table customer_profiles enable row level security;
create policy customer_profiles_own on customer_profiles for all to bm_user using (user_id = app.uid()) with check (user_id = app.uid());
grant select, insert, update on customer_profiles to bm_user;

-- Vendors: members see their own vendor; the public sees approved stores only.
alter table vendors enable row level security;
create policy vendors_member on vendors for select to bm_user using (id in (select app.my_vendor_ids()));
create policy vendors_public on vendors for select to bm_anon, bm_user using (status = 'approved');
-- Private business details (legal name, contacts, address, registration) are
-- never readable by request roles; owners read them through server code.
grant select (id, seller_type, trading_name, country, description, status, created_at) on vendors to bm_anon, bm_user;
grant update (trading_name, description) on vendors to bm_user;
create policy vendors_member_update on vendors for update to bm_user
  using (id in (select app.my_vendor_ids())) with check (id in (select app.my_vendor_ids()));

alter table vendor_members enable row level security;
create policy vendor_members_self on vendor_members for select to bm_user using (user_id = app.uid() or vendor_id in (select app.my_vendor_ids()));
grant select on vendor_members to bm_user;

alter table stores enable row level security;
create policy stores_public on stores for select to bm_anon, bm_user
  using (exists (select 1 from vendors v where v.id = vendor_id and v.status = 'approved'));
create policy stores_member on stores for select to bm_user using (vendor_id in (select app.my_vendor_ids()));
create policy stores_member_update on stores for update to bm_user
  using (vendor_id in (select app.my_vendor_ids())) with check (vendor_id in (select app.my_vendor_ids()));
grant select on stores to bm_anon, bm_user;
grant update (name, description, logo_file_id, cover_file_id, contact_email, contact_phone,
              return_policy, shipping_policy, delivery_fee_minor) on stores to bm_user;

-- Products: public sees visible products; vendor members see and edit their own.
alter table products enable row level security;
create policy products_public on products for select to bm_anon, bm_user using (app.product_visible(products));
create policy products_member on products for select to bm_user using (vendor_id in (select app.my_vendor_ids()));
create policy products_member_insert on products for insert to bm_user
  with check (vendor_id in (select app.my_vendor_ids()) and approval_status = 'draft' and publication_status = 'unpublished' and not is_featured);
create policy products_member_update on products for update to bm_user
  using (vendor_id in (select app.my_vendor_ids())) with check (vendor_id in (select app.my_vendor_ids()));
grant select on products to bm_anon, bm_user;
grant insert (vendor_id, store_id, category_id, brand_id, manufacturer, model, name, slug, sku, short_description,
              description, specifications, attributes, selling_mode, currency, weight_grams, requires_fitting,
              delivery_days_min, delivery_days_max, returnable, return_window_days) on products to bm_user;
grant update (category_id, brand_id, manufacturer, model, name, short_description, description, specifications,
              attributes, selling_mode, weight_grams, requires_fitting, delivery_days_min, delivery_days_max,
              returnable, return_window_days) on products to bm_user;

alter table product_variants enable row level security;
create policy variants_public on product_variants for select to bm_anon, bm_user
  using (is_active and exists (select 1 from products p where p.id = product_id and app.product_visible(p)));
create policy variants_member on product_variants for all to bm_user
  using (exists (select 1 from products p where p.id = product_id and p.vendor_id in (select app.my_vendor_ids())))
  with check (exists (select 1 from products p where p.id = product_id and p.vendor_id in (select app.my_vendor_ids())));
grant select on product_variants to bm_anon, bm_user;
grant insert, delete on product_variants to bm_user;
grant update (sku, name, options, price_minor, compare_at_minor, track_stock, is_active, is_default) on product_variants to bm_user;

alter table product_images enable row level security;
create policy images_public on product_images for select to bm_anon, bm_user
  using (moderation = 'approved' and exists (select 1 from products p where p.id = product_id and app.product_visible(p)));
create policy images_member on product_images for all to bm_user
  using (exists (select 1 from products p where p.id = product_id and p.vendor_id in (select app.my_vendor_ids())))
  with check (exists (select 1 from products p where p.id = product_id and p.vendor_id in (select app.my_vendor_ids())));
grant select on product_images to bm_anon;
grant select, insert, update, delete on product_images to bm_user;

alter table recently_viewed enable row level security;
create policy recently_viewed_own on recently_viewed for all to bm_user using (user_id = app.uid()) with check (user_id = app.uid());
grant select, insert, update, delete on recently_viewed to bm_user;

-- Providers and services.
alter table providers enable row level security;
create policy providers_public on providers for select to bm_anon, bm_user using (app.provider_listable(id));
create policy providers_member on providers for select to bm_user using (id in (select app.my_provider_ids()));
create policy providers_member_update on providers for update to bm_user
  using (id in (select app.my_provider_ids())) with check (id in (select app.my_provider_ids()));
grant select (id, kind, org_type, slug, display_name, professional_title, profession_id, country, city, area, bio,
              photo_file_id, verification_status, rating_avg, rating_count, created_at) on providers to bm_anon, bm_user;
grant update (display_name, professional_title, city, area, bio, photo_file_id) on providers to bm_user;

alter table provider_members enable row level security;
create policy provider_members_self on provider_members for select to bm_user using (user_id = app.uid() or provider_id in (select app.my_provider_ids()));
grant select on provider_members to bm_user;

alter table qualifications enable row level security;
create policy qualifications_member on qualifications for select to bm_user using (provider_id in (select app.my_provider_ids()));
create policy qualifications_public on qualifications for select to bm_anon, bm_user using (verified and app.provider_listable(provider_id));
grant select (id, provider_id, title, institution, year_awarded, verified) on qualifications to bm_anon, bm_user;

alter table licences enable row level security;
create policy licences_member on licences for select to bm_user using (provider_id in (select app.my_provider_ids()));
grant select on licences to bm_user;

alter table services enable row level security;
create policy services_public on services for select to bm_anon, bm_user using (app.service_visible(services));
create policy services_member on services for select to bm_user using (provider_id in (select app.my_provider_ids()));
create policy services_member_update on services for update to bm_user
  using (provider_id in (select app.my_provider_ids())) with check (provider_id in (select app.my_provider_ids()));
grant select on services to bm_anon, bm_user;
grant update (name, description, delivery_modes, city, price_mode, price_minor, duration_minutes,
              booking_requirements, cancellation_policy, is_active) on services to bm_user;

alter table service_images enable row level security;
create policy service_images_public on service_images for select to bm_anon, bm_user
  using (exists (select 1 from services s where s.id = service_id and app.service_visible(s)));
create policy service_images_member on service_images for all to bm_user
  using (exists (select 1 from services s where s.id = service_id and s.provider_id in (select app.my_provider_ids())))
  with check (exists (select 1 from services s where s.id = service_id and s.provider_id in (select app.my_provider_ids())));
grant select on service_images to bm_anon;
grant select, insert, update, delete on service_images to bm_user;

alter table availability_rules enable row level security;
create policy availability_public on availability_rules for select to bm_anon, bm_user using (app.provider_listable(provider_id));
create policy availability_member on availability_rules for all to bm_user
  using (provider_id in (select app.my_provider_ids())) with check (provider_id in (select app.my_provider_ids()));
grant select on availability_rules to bm_anon;
grant select, insert, update, delete on availability_rules to bm_user;

alter table availability_exceptions enable row level security;
create policy exceptions_public on availability_exceptions for select to bm_anon, bm_user using (app.provider_listable(provider_id));
create policy exceptions_member on availability_exceptions for all to bm_user
  using (provider_id in (select app.my_provider_ids())) with check (provider_id in (select app.my_provider_ids()));
grant select on availability_exceptions to bm_anon;
grant select, insert, update, delete on availability_exceptions to bm_user;

alter table reviews enable row level security;
create policy reviews_public on reviews for select to bm_anon, bm_user using (status = 'published');
grant select (id, kind, product_id, service_id, rating, body, created_at) on reviews to bm_anon, bm_user;

alter table notifications enable row level security;
create policy notifications_own on notifications for select to bm_user using (user_id = app.uid() and channel = 'in_app');
create policy notifications_own_update on notifications for update to bm_user using (user_id = app.uid()) with check (user_id = app.uid());
grant select on notifications to bm_user;
grant update (read_at) on notifications to bm_user;

alter table support_tickets enable row level security;
create policy tickets_own on support_tickets for select to bm_user using (user_id = app.uid());
grant select on support_tickets to bm_user;
alter table ticket_messages enable row level security;
create policy ticket_messages_own on ticket_messages for select to bm_user
  using (exists (select 1 from support_tickets t where t.id = ticket_id and t.user_id = app.uid()));
grant select on ticket_messages to bm_user;

-- Commerce: customers see their own; vendor members see their share.
alter table commerce.carts enable row level security;
create policy carts_own on commerce.carts for select to bm_user using (user_id = app.uid());
grant select on commerce.carts to bm_user;
alter table commerce.cart_items enable row level security;
create policy cart_items_own on commerce.cart_items for select to bm_user
  using (exists (select 1 from commerce.carts c where c.id = cart_id and c.user_id = app.uid()));
grant select on commerce.cart_items to bm_user;

alter table commerce.orders enable row level security;
create policy orders_customer on commerce.orders for select to bm_user using (customer_id = app.uid());
grant select on commerce.orders to bm_user;

alter table commerce.vendor_orders enable row level security;
create policy vendor_orders_customer on commerce.vendor_orders for select to bm_user
  using (exists (select 1 from commerce.orders o where o.id = order_id and o.customer_id = app.uid()));
create policy vendor_orders_vendor on commerce.vendor_orders for select to bm_user using (vendor_id in (select app.my_vendor_ids()));
grant select on commerce.vendor_orders to bm_user;

alter table commerce.order_items enable row level security;
create policy order_items_customer on commerce.order_items for select to bm_user
  using (exists (select 1 from commerce.orders o where o.id = order_id and o.customer_id = app.uid()));
create policy order_items_vendor on commerce.order_items for select to bm_user
  using (exists (select 1 from commerce.vendor_orders vo where vo.id = vendor_order_id and vo.vendor_id in (select app.my_vendor_ids())));
grant select on commerce.order_items to bm_user;

alter table commerce.order_events enable row level security;
create policy order_events_customer on commerce.order_events for select to bm_user
  using (exists (select 1 from commerce.orders o where o.id = order_id and o.customer_id = app.uid()));
create policy order_events_vendor on commerce.order_events for select to bm_user
  using (exists (select 1 from commerce.vendor_orders vo where vo.id = vendor_order_id and vo.vendor_id in (select app.my_vendor_ids())));
grant select on commerce.order_events to bm_user;

alter table commerce.payment_intents enable row level security;
create policy payment_intents_own on commerce.payment_intents for select to bm_user using (user_id = app.uid());
grant select on commerce.payment_intents to bm_user;

alter table commerce.subscription_plans enable row level security;
create policy plans_read on commerce.subscription_plans for select to bm_anon, bm_user using (is_active);
grant select on commerce.subscription_plans to bm_anon, bm_user;

alter table commerce.subscriptions enable row level security;
create policy subscriptions_member on commerce.subscriptions for select to bm_user using (vendor_id in (select app.my_vendor_ids()));
grant select on commerce.subscriptions to bm_user;

alter table commerce.subscription_invoices enable row level security;
create policy invoices_member on commerce.subscription_invoices for select to bm_user using (vendor_id in (select app.my_vendor_ids()));
grant select on commerce.subscription_invoices to bm_user;

alter table commerce.payouts enable row level security;
create policy payouts_member on commerce.payouts for select to bm_user
  using (vendor_id in (select app.my_vendor_ids()) or provider_id in (select app.my_provider_ids()));
grant select on commerce.payouts to bm_user;

alter table commerce.refunds enable row level security;
create policy refunds_requester on commerce.refunds for select to bm_user using (requested_by = app.uid());
create policy refunds_vendor on commerce.refunds for select to bm_user
  using (exists (select 1 from commerce.vendor_orders vo where vo.id = vendor_order_id and vo.vendor_id in (select app.my_vendor_ids())));
grant select on commerce.refunds to bm_user;

alter table commerce.quote_groups enable row level security;
create policy quote_groups_customer on commerce.quote_groups for select to bm_user using (customer_id = app.uid());
create policy quote_groups_vendor on commerce.quote_groups for select to bm_user
  using (exists (select 1 from commerce.quote_requests r where r.group_id = id and r.vendor_id in (select app.my_vendor_ids())));
grant select on commerce.quote_groups to bm_user;

alter table commerce.quote_requests enable row level security;
create policy quote_requests_customer on commerce.quote_requests for select to bm_user
  using (exists (select 1 from commerce.quote_groups g where g.id = group_id and g.customer_id = app.uid()));
create policy quote_requests_vendor on commerce.quote_requests for select to bm_user using (vendor_id in (select app.my_vendor_ids()));
grant select on commerce.quote_requests to bm_user;

alter table commerce.quotes enable row level security;
create policy quotes_customer on commerce.quotes for select to bm_user
  using (exists (select 1 from commerce.quote_requests r join commerce.quote_groups g on g.id = r.group_id
                 where r.id = request_id and g.customer_id = app.uid()));
create policy quotes_vendor on commerce.quotes for select to bm_user using (vendor_id in (select app.my_vendor_ids()));
grant select on commerce.quotes to bm_user;

alter table commerce.quote_messages enable row level security;
create policy quote_messages_party on commerce.quote_messages for select to bm_user
  using (exists (select 1 from commerce.quote_requests r join commerce.quote_groups g on g.id = r.group_id
                 where r.id = request_id and (g.customer_id = app.uid() or r.vendor_id in (select app.my_vendor_ids()))));
grant select on commerce.quote_messages to bm_user;

alter table commerce.service_baskets enable row level security;
create policy baskets_own on commerce.service_baskets for select to bm_user using (user_id = app.uid());
grant select on commerce.service_baskets to bm_user;
alter table commerce.service_basket_items enable row level security;
create policy basket_items_own on commerce.service_basket_items for select to bm_user
  using (exists (select 1 from commerce.service_baskets b where b.id = basket_id and b.user_id = app.uid()));
grant select on commerce.service_basket_items to bm_user;

alter table commerce.bookings enable row level security;
create policy bookings_customer on commerce.bookings for select to bm_user using (customer_id = app.uid());
create policy bookings_provider on commerce.bookings for select to bm_user using (provider_id in (select app.my_provider_ids()));
grant select on commerce.bookings to bm_user;

alter table commerce.booking_events enable row level security;
create policy booking_events_party on commerce.booking_events for select to bm_user
  using (exists (select 1 from commerce.bookings b where b.id = booking_id
                 and (b.customer_id = app.uid() or b.provider_id in (select app.my_provider_ids()))));
grant select on commerce.booking_events to bm_user;

-- Tables with no request-role access at all (server code only):
-- sessions, permissions, roles, role_permissions, admin_roles, settings, fx_rates, rate_limits,
-- vendor_documents, vendor_payout_accounts, inventory_movements, verification_records,
-- licence_rules, commerce.payment_events, commerce.ledger_entries, commerce.commission_rules,
-- every clinical.* and audit.* table.
do $$
declare t text;
begin
  foreach t in array array['sessions', 'permissions', 'roles', 'role_permissions', 'admin_roles', 'settings',
                           'fx_rates', 'rate_limits', 'vendor_documents', 'vendor_payout_accounts',
                           'inventory_movements', 'verification_records', 'licence_rules'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
alter table commerce.payment_events enable row level security;
alter table commerce.ledger_entries enable row level security;
alter table commerce.commission_rules enable row level security;
