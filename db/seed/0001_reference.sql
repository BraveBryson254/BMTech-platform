-- Reference data: countries, admin roles, settings, plans, categories,
-- attribute schemas, service categories and professions.
-- Idempotent. Contains no products, prices or people.

insert into countries (code, name, currency, is_active) values
  ('KE', 'Kenya', 'KES', true),
  ('UG', 'Uganda', 'UGX', false),
  ('TZ', 'Tanzania', 'TZS', false),
  ('RW', 'Rwanda', 'RWF', false),
  ('GB', 'United Kingdom', 'GBP', false),
  ('US', 'United States', 'USD', false)
on conflict (code) do nothing;

insert into permissions (code, description) values
  ('admins.manage', 'Grant and revoke admin roles'),
  ('audit.view', 'Read the audit log'),
  ('catalogue.manage', 'Categories, attribute schemas, brands and service categories'),
  ('content.manage', 'Homepage banners and featured items'),
  ('products.moderate', 'Approve, reject and archive products; moderate images'),
  ('vendors.review', 'Approve, reject and suspend vendors; read vendor documents'),
  ('providers.verify', 'Review providers and licences; record verification evidence'),
  ('services.moderate', 'Approve and reject service listings'),
  ('customers.manage', 'View customers and change account status'),
  ('orders.manage', 'View all orders, bookings and quotations; intervene in disputes'),
  ('support.manage', 'Answer support tickets and complaints'),
  ('finance.view', 'View payments, ledger, subscriptions, payouts and reports'),
  ('finance.manage', 'Refunds, payouts, subscription pricing, commission and exchange rates'),
  ('settings.manage', 'Platform settings, countries and notification channels')
on conflict (code) do nothing;

insert into roles (code, name, description) values
  ('super_admin', 'Super admin', 'Everything, including granting admin roles'),
  ('operations', 'Operations', 'Catalogue, vendors, orders, bookings, quotations and support'),
  ('verifier', 'Verifier', 'Vendor and provider verification, service approval'),
  ('finance', 'Finance', 'Payments, refunds, payouts, pricing and reports'),
  ('content', 'Content', 'Homepage merchandising and catalogue structure'),
  ('support', 'Support', 'Answers support tickets and complaints; no finance or verification access')
on conflict (code) do nothing;

insert into role_permissions (role_code, permission_code)
select 'super_admin', code from permissions
union all select 'operations', unnest(array['catalogue.manage', 'products.moderate', 'vendors.review', 'services.moderate',
  'customers.manage', 'orders.manage', 'support.manage', 'finance.view'])
union all select 'verifier', unnest(array['vendors.review', 'providers.verify', 'services.moderate'])
union all select 'finance', unnest(array['finance.view', 'finance.manage', 'orders.manage'])
union all select 'content', unnest(array['content.manage', 'catalogue.manage'])
union all select 'support', 'support.manage'
on conflict do nothing;

insert into settings (key, value, description) values
  ('market.default_currency', '"KES"', 'Currency used for listings and checkout'),
  ('subscriptions.grace_days', '7', 'Days a vendor keeps selling after a missed renewal'),
  ('subscriptions.reminder_days', '5', 'Days before renewal to send a reminder'),
  ('orders.payment_window_minutes', '60', 'Unpaid orders expire and release stock after this'),
  ('bookings.hold_minutes', '15', 'How long a chosen slot is held during checkout'),
  ('payouts.hold_days_after_delivery', '7', 'Days after delivery before a vendor share is payable'),
  ('payouts.hold_days_after_service', '3', 'Days after a completed booking before the provider share is payable'),
  ('providers.commission_bps', '0', 'Platform share of paid bookings, in basis points. 0 until BMTech approves provider monetisation.'),
  ('quotes.document_retention_days', '180', 'Health documents attached to quotations are purged after this'),
  ('notifications.channels', '{"email": true, "sms": false, "whatsapp": false}', 'Outbound channels in use'),
  ('verification.vendor_documents', '{"individual": ["identity"], "business": ["identity", "business_registration"]}', 'Documents a vendor must upload')
on conflict (key) do nothing;

-- The directive's commercial reference price: USD 10.00 per month for product vendors.
insert into commerce.subscription_plans (code, name, audience, price_minor, currency, interval_months)
values ('vendor-monthly', 'Vendor marketplace subscription', 'vendor', 1000, 'USD', 1)
on conflict (code) do nothing;

-- No commission rule is seeded: commission is 0 until finance proposes a rule and it is approved (Admin → Settings).

-- Product categories.
create temporary table seed_categories (parent text, slug text, name text, sort int, healthcare boolean) on commit drop;
insert into seed_categories values
  (null, 'orthotics', 'Orthotics', 1, true),
  ('orthotics', 'ankle-foot-orthoses', 'Ankle-foot orthoses (AFO)', 1, true),
  ('orthotics', 'knee-ankle-foot-orthoses', 'Knee-ankle-foot orthoses (KAFO)', 2, true),
  ('orthotics', 'knee-orthoses', 'Knee orthoses', 3, true),
  ('orthotics', 'spinal-orthoses', 'Spinal orthoses', 4, true),
  ('orthotics', 'cervical-collars', 'Cervical collars', 5, true),
  ('orthotics', 'foot-orthoses', 'Foot orthoses', 6, true),
  ('orthotics', 'insoles-arch-supports', 'Insoles and arch supports', 7, true),
  ('orthotics', 'wrist-hand-orthoses', 'Wrist and hand orthoses', 8, true),
  ('orthotics', 'elbow-orthoses', 'Elbow orthoses', 9, true),
  ('orthotics', 'shoulder-supports', 'Shoulder supports', 10, true),
  ('orthotics', 'braces-stabilisation', 'Braces and stabilisation devices', 11, true),
  ('orthotics', 'custom-orthotic-devices', 'Custom orthotic devices', 12, true),
  (null, 'prosthetics', 'Prosthetics', 2, true),
  ('prosthetics', 'above-knee-prostheses', 'Above-knee prostheses', 1, true),
  ('prosthetics', 'below-knee-prostheses', 'Below-knee prostheses', 2, true),
  ('prosthetics', 'upper-limb-prostheses', 'Upper-limb prostheses', 3, true),
  ('prosthetics', 'prosthetic-feet', 'Prosthetic feet', 4, true),
  ('prosthetics', 'prosthetic-knees', 'Prosthetic knees', 5, true),
  ('prosthetics', 'prosthetic-hands', 'Prosthetic hands', 6, true),
  ('prosthetics', 'prosthetic-liners', 'Prosthetic liners', 7, true),
  ('prosthetics', 'suspension-systems', 'Suspension systems', 8, true),
  ('prosthetics', 'prosthetic-sockets', 'Prosthetic sockets', 9, true),
  ('prosthetics', 'pylons-connectors', 'Pylons and connectors', 10, true),
  ('prosthetics', 'cosmetic-components', 'Cosmetic prosthetic components', 11, true),
  ('prosthetics', 'myoelectric-components', 'Myoelectric components', 12, true),
  ('prosthetics', 'prosthetic-accessories', 'Prosthetic accessories', 13, true),
  ('prosthetics', 'custom-prosthetic-devices', 'Custom prosthetic devices', 14, true),
  (null, 'mobility-assistive', 'Mobility & Assistive Devices', 3, true),
  ('mobility-assistive', 'wheelchairs', 'Wheelchairs', 1, true),
  ('mobility-assistive', 'walking-frames', 'Walking frames', 2, true),
  ('mobility-assistive', 'crutches', 'Crutches', 3, true),
  ('mobility-assistive', 'walking-sticks', 'Walking sticks', 4, true),
  ('mobility-assistive', 'mobility-accessories', 'Mobility accessories', 5, true),
  ('mobility-assistive', 'patient-transfer', 'Patient transfer equipment', 6, true),
  ('mobility-assistive', 'accessibility-equipment', 'Accessibility equipment', 7, true),
  (null, 'rehabilitation', 'Rehabilitation Equipment', 4, true),
  ('rehabilitation', 'physiotherapy-equipment', 'Physiotherapy equipment', 1, true),
  ('rehabilitation', 'exercise-rehabilitation', 'Exercise and rehabilitation equipment', 2, true),
  ('rehabilitation', 'therapeutic-devices', 'Therapeutic devices', 3, true),
  ('rehabilitation', 'rehabilitation-accessories', 'Rehabilitation accessories', 4, true),
  ('rehabilitation', 'balance-mobility', 'Balance and mobility equipment', 5, true),
  (null, 'medical-equipment', 'Medical Equipment & Supplies', 5, true),
  ('medical-equipment', 'clinical-equipment', 'Clinical equipment', 1, true),
  ('medical-equipment', 'diagnostic-equipment', 'Diagnostic equipment', 2, true),
  ('medical-equipment', 'medical-consumables', 'Medical consumables', 3, true),
  ('medical-equipment', 'patient-care', 'Patient care equipment', 4, true),
  ('medical-equipment', 'hospital-supplies', 'Hospital supplies', 5, true),
  (null, 'general', 'General Commerce', 6, false);

insert into categories (parent_id, slug, name, sort, is_healthcare)
select null, slug, name, sort, healthcare from seed_categories where parent is null
on conflict (slug) do nothing;
insert into categories (parent_id, slug, name, sort, is_healthcare)
select p.id, s.slug, s.name, s.sort, s.healthcare
from seed_categories s join categories p on p.slug = s.parent
on conflict (slug) do nothing;

-- Attribute schemas on the top-level categories; subcategories inherit them.
create temporary table seed_attrs (category text, key text, label text, type text, options jsonb, unit text, filterable boolean, sort int) on commit drop;
insert into seed_attrs values
  ('orthotics', 'anatomical_application', 'Anatomical application', 'enum', '["Foot", "Ankle and foot", "Knee", "Hip", "Spine", "Neck", "Wrist and hand", "Elbow", "Shoulder"]', null, true, 1),
  ('orthotics', 'limb', 'Upper or lower limb', 'enum', '["Upper limb", "Lower limb", "Spine and trunk"]', null, true, 2),
  ('orthotics', 'side', 'Side', 'enum', '["Left", "Right", "Bilateral", "Either"]', null, true, 3),
  ('orthotics', 'build', 'Standard or custom-made', 'enum', '["Standard", "Custom-made"]', null, true, 4),
  ('orthotics', 'material', 'Material', 'text', null, null, true, 5),
  ('orthotics', 'size', 'Size', 'text', null, null, true, 6),
  ('orthotics', 'weight', 'Weight', 'number', null, 'g', false, 7),
  ('orthotics', 'intended_use', 'Intended use', 'text', null, null, false, 8),
  ('orthotics', 'fitting_required', 'Professional fitting required', 'boolean', null, null, true, 9),
  ('orthotics', 'assessment_required', 'Assessment required first', 'boolean', null, null, true, 10),
  ('prosthetics', 'limb', 'Upper or lower limb', 'enum', '["Upper limb", "Lower limb"]', null, true, 1),
  ('prosthetics', 'amputation_level', 'Amputation level', 'multi_enum', '["Partial foot", "Ankle", "Below knee", "Knee disarticulation", "Above knee", "Hip", "Partial hand", "Wrist", "Below elbow", "Elbow", "Above elbow", "Shoulder"]', null, true, 2),
  ('prosthetics', 'side', 'Side', 'enum', '["Left", "Right", "Either"]', null, true, 3),
  ('prosthetics', 'build', 'Standard or custom-made', 'enum', '["Standard", "Custom-made"]', null, true, 4),
  ('prosthetics', 'material', 'Material', 'text', null, null, true, 5),
  ('prosthetics', 'compatibility', 'Compatibility', 'text', null, null, true, 6),
  ('prosthetics', 'activity_level', 'Activity level', 'multi_enum', '["K1", "K2", "K3", "K4"]', null, true, 7),
  ('prosthetics', 'max_user_weight', 'Maximum user weight', 'number', null, 'kg', true, 8),
  ('prosthetics', 'weight', 'Weight', 'number', null, 'g', false, 9),
  ('prosthetics', 'intended_use', 'Intended use', 'text', null, null, false, 10),
  ('prosthetics', 'fitting_required', 'Professional fitting required', 'boolean', null, null, true, 11),
  ('prosthetics', 'assessment_required', 'Assessment required first', 'boolean', null, null, true, 12),
  ('mobility-assistive', 'max_user_weight', 'Maximum user weight', 'number', null, 'kg', true, 1),
  ('mobility-assistive', 'foldable', 'Foldable', 'boolean', null, null, true, 2),
  ('mobility-assistive', 'material', 'Material', 'text', null, null, true, 3),
  ('mobility-assistive', 'seat_width', 'Seat width', 'number', null, 'cm', false, 4),
  ('mobility-assistive', 'weight', 'Weight', 'number', null, 'kg', false, 5),
  ('rehabilitation', 'intended_use', 'Intended use', 'text', null, null, false, 1),
  ('rehabilitation', 'material', 'Material', 'text', null, null, true, 2),
  ('rehabilitation', 'powered', 'Mains or battery powered', 'boolean', null, null, true, 3),
  ('medical-equipment', 'intended_use', 'Intended use', 'text', null, null, false, 1),
  ('medical-equipment', 'single_use', 'Single use', 'boolean', null, null, true, 2),
  ('medical-equipment', 'sterile', 'Supplied sterile', 'boolean', null, null, true, 3);

insert into attribute_definitions (category_id, key, label, type, options, unit, is_filterable, sort)
select c.id, a.key, a.label, a.type, a.options, a.unit, a.filterable, a.sort
from seed_attrs a join categories c on c.slug = a.category
on conflict (category_id, key) do nothing;

-- Professions offered through the services marketplace.
insert into professions (slug, name, group_kind) values
  ('physiotherapist', 'Physiotherapist', 'healthcare'),
  ('orthotist-prosthetist', 'Orthotist and prosthetist', 'healthcare'),
  ('rehabilitation-specialist', 'Rehabilitation specialist', 'healthcare'),
  ('medical-equipment-technician', 'Medical equipment technician', 'technical'),
  ('software-developer', 'Software developer', 'technical'),
  ('it-consultant', 'IT consultant', 'technical'),
  ('electrician', 'Electrician', 'technical'),
  ('equipment-repair-technician', 'Equipment repair technician', 'technical'),
  ('business-consultant', 'Business consultant', 'business')
on conflict (slug) do nothing;

-- Kenyan licence rules. Every row needs admin confirmation (needs_review)
-- before it is relied on; regulator names must be checked against the
-- regulator's own register.
insert into licence_rules (profession_id, country, licence_required, regulator_name, renewal_months, notes)
select p.id, 'KE', r.required, r.regulator, r.renewal, r.notes
from (values
  ('physiotherapist', true, 'Physiotherapy Council of Kenya', 12, 'Confirm renewal cycle and online register lookup.'),
  ('orthotist-prosthetist', true, 'To be confirmed by admin', 12, 'Confirm the regulator responsible for orthopaedic technologists.'),
  ('rehabilitation-specialist', true, 'To be confirmed by admin', 12, 'Depends on the cadre; set per profession before approval.'),
  ('electrician', true, 'Energy and Petroleum Regulatory Authority (EPRA)', 12, 'Confirm licence class required for each electrical service.'),
  ('medical-equipment-technician', false, null, null, 'Confirm whether biomedical engineering technicians need registration.'),
  ('software-developer', false, null, null, null),
  ('it-consultant', false, null, null, null),
  ('equipment-repair-technician', false, null, null, null),
  ('business-consultant', false, null, null, null)
) as r(slug, required, regulator, renewal, notes)
join professions p on p.slug = r.slug
on conflict (profession_id, country) do nothing;

create temporary table seed_service_categories (slug text, name text, group_kind text, profession text, sort int) on commit drop;
insert into seed_service_categories values
  ('physiotherapy', 'Physiotherapy', 'healthcare', 'physiotherapist', 1),
  ('orthotic-assessment', 'Orthotic assessment', 'healthcare', 'orthotist-prosthetist', 2),
  ('prosthetic-assessment', 'Prosthetic assessment', 'healthcare', 'orthotist-prosthetist', 3),
  ('prosthetic-fitting', 'Prosthetic fitting', 'healthcare', 'orthotist-prosthetist', 4),
  ('orthotic-fitting', 'Orthotic fitting', 'healthcare', 'orthotist-prosthetist', 5),
  ('prosthetic-maintenance', 'Prosthetic maintenance', 'healthcare', 'orthotist-prosthetist', 6),
  ('orthotic-repairs', 'Orthotic repairs', 'healthcare', 'orthotist-prosthetist', 7),
  ('rehabilitation-consultations', 'Rehabilitation consultations', 'healthcare', 'rehabilitation-specialist', 8),
  ('home-rehabilitation', 'Home-based rehabilitation', 'healthcare', 'rehabilitation-specialist', 9),
  ('mobility-assessments', 'Mobility assessments', 'healthcare', 'rehabilitation-specialist', 10),
  ('medical-equipment-servicing', 'Medical equipment servicing', 'healthcare', 'medical-equipment-technician', 11),
  ('software-development', 'Software development', 'professional', 'software-developer', 20),
  ('website-development', 'Website development', 'professional', 'software-developer', 21),
  ('it-consultancy', 'IT consultancy', 'professional', 'it-consultant', 22),
  ('technical-support', 'Technical support', 'professional', 'it-consultant', 23),
  ('electrical-services', 'Electrical services', 'professional', 'electrician', 24),
  ('equipment-repairs', 'Equipment repairs', 'professional', 'equipment-repair-technician', 25),
  ('business-consultancy', 'Business consultancy', 'professional', 'business-consultant', 26),
  ('other-professional', 'Other approved professional services', 'professional', null, 27);

insert into service_categories (slug, name, group_kind, profession_id, sort)
select s.slug, s.name, s.group_kind, p.id, s.sort
from seed_service_categories s left join professions p on p.slug = s.profession
on conflict (slug) do nothing;

-- Proposed launch commission rates (master prompt Part 3.4): inactive proposals awaiting validation and Super Admin activation.
-- Service-category mapping of "rehabilitation", "home healthcare" and "repairs" is a proposal too; admins can change it.
insert into commerce.commission_rules (scope, category_id, rate_bps, note, proposal_source)
select 'category', c.id, x.bps, x.label || ': proposed rate, pending validation', 'master-prompt-3.4'
  from (values ('orthotics', 1000, 'Orthotics and prosthetics'), ('prosthetics', 1000, 'Orthotics and prosthetics'),
               ('mobility-assistive', 1000, 'Mobility equipment'), ('medical-equipment', 1000, 'Medical equipment')) x(slug, bps, label)
  join categories c on c.slug = x.slug and c.parent_id is null
 where not exists (select 1 from commerce.commission_rules r where r.category_id = c.id and r.proposal_source = 'master-prompt-3.4');
insert into commerce.commission_rules (scope, service_category_id, rate_bps, note, proposal_source)
select 'service_category', c.id, x.bps, x.label || ': proposed rate, pending validation (category mapping to confirm)', 'master-prompt-3.4'
  from (values ('physiotherapy', 1200, 'Rehabilitation services'), ('rehabilitation-consultations', 1200, 'Rehabilitation services'),
               ('mobility-assessments', 1200, 'Rehabilitation services'), ('home-rehabilitation', 1200, 'Home healthcare'),
               ('prosthetic-maintenance', 1000, 'Repairs and technical services'), ('orthotic-repairs', 1000, 'Repairs and technical services'),
               ('medical-equipment-servicing', 1000, 'Repairs and technical services')) x(slug, bps, label)
  join service_categories c on c.slug = x.slug
 where not exists (select 1 from commerce.commission_rules r where r.service_category_id = c.id and r.proposal_source = 'master-prompt-3.4');
