# Architecture

A modular monolith: one Next.js deployable with module boundaries in code. Each module's database work, rules and
authorisation sit in `src/server/<module>`; pages and server actions in `src/app` only call into them.

## Stack

- **Next.js 16.5** App Router, React 19, TypeScript strict, `cacheComponents` on. Pages that read cookies or the
  database render inside `<Suspense>`; components that read the database without reading cookies call `await connection()`.
- **Postgres**: Supabase in staging and production (postgres.js); embedded **PGlite** in development and tests
  (`src/server/db`). Migrations in `db/migrations`, reference data in `db/seed`, applied by `npm run db:migrate|db:seed`
  and automatically on boot of an embedded database.
- **Tailwind CSS 4** tokens in `src/app/globals.css`; GSAP for the company pages' motion.
- **zod 4** validates every form and API input (`src/server/validation.ts`).
- **Paystack** behind a `PaymentProvider` interface (`src/server/payments/provider.ts`).
- **Resend** for transactional email behind an `EmailSender` interface (`src/server/notifications/email.ts`).
- Files: local disk in development, Supabase Storage in production (`src/server/storage.ts`). Private documents are
  AES-256-GCM encrypted before storage (`src/server/crypto.ts`).

## Source layout

```
src/
  app/                    routes; each area has its own actions.ts (server actions) calling src/server
    (auth)/ login, register        account/ orders, quotes, bookings, notifications, settings
    shop/ c/ p/ store/ search/      cart/ checkout/ orders/ payments/return
    sell/ vendor/                   join/provider/ provider/ services/ providers/ quotes/
    admin/                          overview, vendors, products, providers, services, orders, quotes, bookings,
                                    finance, subscriptions, analytics, catalogue, brands, content, settings, team, audit
    api/cron/[job]  api/webhooks/paystack  api/admin/reports/[report]
    files/[id]  (private documents, access-checked)   media/img/[id]/[file]  (public images)
  components/             design-system, forms (ActionForm), app (Panel, Table, Status), market, orders, provider, home
  server/
    db/                   driver selection, asUser (RLS) / asService, migrations
    auth/                 sessions, password hashing, guards (requireViewer, requirePermission)
    catalogue/            search, facets, product pages
    vendors/              onboarding, products, subscription ($10 plan)
    orders/               cart, checkout, fulfilment, refunds, payouts, queries
    quotes/               quotation requests, clinical measurements, retention
    providers/            onboarding and licences, services, availability and bookings
    payments/             provider interface, intents, webhook, ledger, event registry
    admin/                finance, analytics + CSV, settings + commission, team, content, catalogue
    notifications/        notify (outbox), dispatch (delivery job), email adapter
    jobs/                 scheduled job registry
  lib/                    formatting, money parsing, class helpers
db/migrations/0001..0010  db/seed/0001_reference.sql
tests/unit  tests/integration (one in-memory database per file)  tests/e2e (Playwright)
```

## Request path

1. A page or server action calls a function in `src/server`.
2. The function establishes who is acting: `requireViewer`, `requirePermission(perm)` or a membership check
   (`assertVendorMember`, provider membership). The browser is never trusted for identity, prices or payment state.
3. Reads made for a person run in `asUser(userId, …)`, which switches to the `bm_user` or `bm_anon` role, so
   Postgres row-level security applies. Trusted work (after an explicit permission check, jobs, webhooks) runs in `asService`.
4. Every change that matters writes an audit event in the same transaction (`src/server/audit.ts`).
5. Notifications are written to an outbox in the same transaction; the `notifications` job delivers them.

Transactions are never nested: on PGlite there is a single connection, and on Postgres nesting would hold two
connections. Code reads what it needs under RLS, then opens a separate service transaction.

## Money

- Integer minor units everywhere (`price_minor`, `amount_minor`); currency stored beside every amount.
- Prices are set by vendors and providers. Nothing in the code or seed contains a product price.
- The vendor plan's reference price is USD 10.00. It is charged in KES at a rate an admin enters; with no rate,
  the charge is refused rather than guessed.
- A double-entry ledger (`commerce.ledger_entries`) records every payment, commission, refund and payout. Each posting
  must balance to zero. GMV, vendor and provider earnings, and platform income are reported separately.

## Business structure

- **Product vendors** pay the monthly subscription. Their products are visible only while the vendor is approved,
  the subscription is active or in grace, and the product is approved and published (`app.product_visible`).
- **Service providers** don't pay the subscription. A provider is listable only when verified; regulated services
  are visible only while a verified licence is current (`app.service_visible`).
- **Commission** is 0 until a rule is proposed by finance and approved by someone with settings access.
- **Payments**: BMTech collects, then pays vendors and providers after fulfilment and a holding period (ADR-006,
  pending legal review).
