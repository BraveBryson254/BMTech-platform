# Database schema

Postgres, four schemas, ten migrations (`db/migrations/0001…0010`). Reference data in `db/seed/0001_reference.sql`
(countries, roles and permissions, settings, the vendor plan, categories, professions, licence rules, service categories).
No products, prices, vendors or providers are seeded.

| Schema | Holds | Access |
|---|---|---|
| `public` | users, sessions, roles, catalogue, vendors, stores, providers, services, files, settings, notifications, content | RLS on every table; column grants hide private columns |
| `commerce` | carts, orders, vendor orders, payments, ledger, refunds, payouts, subscriptions, commission, quotes, bookings | No grants to `bm_anon`/`bm_user`; read through server code only |
| `clinical` | quote measurements (encrypted), quote documents, access log | No grants; reads are logged to `clinical.access_log` |
| `audit` | `audit.events`, append-only | No grants; written in the same transaction as the change |

## Migration strategy

- Files are applied in name order, each in its own transaction, and recorded in `public._migrations`.
- A migration is never edited after it has shipped; changes come as a new file (for example 0010 removes the old
  placeholder commission rule instead of editing the seed history).
- Seeds are idempotent (`on conflict do nothing`), so `db:seed` is safe to re-run.
- Destructive changes keep data: vendor and provider records are never deleted after a subscription lapses or a licence
  expires; their status changes instead.

## Entity relationships (core)

```mermaid
erDiagram
  users ||--o{ admin_roles : "has"
  roles ||--o{ role_permissions : "grants"
  users ||--o{ vendor_members : "belongs to"
  vendors ||--o{ vendor_members : ""
  vendors ||--|| stores : "has"
  vendors ||--o{ vendor_documents : "uploads"
  vendors ||--o| vendor_payout_accounts : "paid to"
  vendors ||--o{ subscriptions : "pays"
  subscription_plans ||--o{ subscriptions : ""
  vendors ||--o{ products : "lists"
  categories ||--o{ products : ""
  categories ||--o{ attribute_definitions : ""
  brands ||--o{ products : ""
  products ||--o{ product_variants : ""
  products ||--o{ product_images : ""
  users ||--o{ carts : ""
  carts ||--o{ cart_items : ""
  users ||--o{ orders : "places"
  orders ||--o{ vendor_orders : "split by vendor"
  vendor_orders ||--o{ order_items : ""
  vendor_orders }o--o| payouts : "paid in"
  orders ||--o{ refunds : ""
  payment_intents ||--o{ ledger_entries : "posts"
  quote_groups ||--o{ quote_requests : "up to 3 vendors"
  quote_requests ||--o{ quotes : "revisions"
  quote_groups ||--o| quote_measurements : "clinical, encrypted"
  users ||--o{ provider_members : ""
  providers ||--o{ provider_members : ""
  professions ||--o{ licence_rules : "per country"
  providers ||--o{ licences : ""
  providers ||--o{ qualifications : ""
  providers ||--o{ services : "offers"
  service_categories ||--o{ services : ""
  providers ||--o{ availability_rules : ""
  services ||--o{ bookings : ""
  users ||--o{ bookings : "books"
  bookings }o--o| payouts : "paid in"
  bookings ||--o{ refunds : ""
```

## Tables by area

**Identity**: `users`, `sessions`, `permissions`, `roles`, `role_permissions`, `admin_roles`, `customer_profiles`,
`addresses`, `rate_limits`. Passwords are hashed (scrypt); sessions are random tokens stored hashed.

**Catalogue**: `categories` (tree, inherited attributes), `attribute_definitions`, `brands`, `products`
(`approval_status` × `publication_status`), `product_variants` (price, stock), `inventory_movements`, `product_images`,
`recently_viewed`.

**Vendors**: `vendors` (`pending_review → approved | changes_requested | rejected`, `suspended`), `vendor_members`,
`vendor_documents` (encrypted files), `vendor_payout_accounts` (encrypted number, masked copy), `stores`.

**Subscriptions**: `subscription_plans` (vendor plan USD 1000 minor), `subscriptions`
(`active → grace → suspended`, renewal from the paid-up date), `subscription_invoices`.

**Orders and money**: `carts`, `cart_items`, `orders`, `vendor_orders` (one per vendor; commission and net share fixed
at checkout), `order_items`, `order_events`, `payment_intents` (one per payment attempt; purpose `order`,
`subscription` or `booking`), `payment_events` (webhook dedupe and log), `ledger_entries`, `refunds`, `payouts`,
`commission_rules` (inactive until approved; `created_by`, `approved_by`).

**Quotations**: `quote_groups`, `quote_requests`, `quotes`, `quote_messages`; `clinical.quote_measurements`,
`clinical.documents` (with `delete_after`), `clinical.access_log`.

**Providers and bookings**: `professions`, `licence_rules` (`needs_review` until an admin confirms), `providers`,
`provider_members`, `qualifications`, `licences` (`verified` requires `verified_by`, `verification_source` and
`evidence_note`, enforced by a check constraint), `verification_records`, `service_categories`, `services`,
`service_images`, `availability_rules`, `availability_exceptions`, `bookings` (exclusion constraint: no overlapping
active bookings for one provider), `booking_events`, `provider_payout_accounts`, `service_baskets` (unused, see limitations).

**Platform**: `settings`, `fx_rates`, `countries`, `files`, `notifications` (outbox with `status`, `attempts`,
`next_attempt_at`), `banners`, `featured_items`, `reviews`, `support_tickets`, `ticket_messages`.

## Key database rules

- `app.product_visible(p)`, `app.vendor_can_sell(v)`, `app.provider_listable(p)`, `app.service_visible(s)` are the single
  definitions of "live". RLS policies, search and featuring all use them.
- `licences`: a verified licence must name who verified it, where and what they found.
- `commission_rules`: an active rule must have an approver; one active default at a time.
- `bookings`: `exclude using gist (provider_id with =, slot with &&)` for held, pending, confirmed and rescheduled bookings.
- `vendor_orders`: `vendor_net_minor = subtotal − discount + delivery − commission` is a check constraint.
- `banners.link`: only site paths or `https://` links.
