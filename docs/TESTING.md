# Testing

| Suite | Command | Result (master implementation pass, 3 Dec 2026) |
|---|---|---|
| Typecheck | `npm run typecheck` | Pass |
| Lint | `npm run lint` | Pass (0 errors, 0 warnings) |
| Build | `npm run build` | Pass |
| Unit + integration (Vitest) | `npm test` | **129 / 129 pass** (18 files) |
| E2E (Playwright) | `npm run e2e` | **27 pass, 5 skipped by design** (desktop × mobile) |

## Unit tests (`tests/unit`)

Money formatting and pricing models, division registry, WCAG contrast of every theme, content rules (no unsupported
titles, Forex disclaimer, valid contact links), platform route registry.

## Integration tests (`tests/integration`)

Each file gets its own in-memory Postgres (PGlite) with all migrations and reference data. Payments use a fake
provider (`tests/helpers/fakePayments.ts`) that records refunds and transfers. Webhooks are signed with a test secret.

| File | Covers |
|---|---|
| `schema` | migrations and the reference seed apply cleanly |
| `catalogue` | search, facets, visibility rules, RLS for drafts |
| `vendors` (7) | application documents and access; decisions and audit; $10 → KES with and without a rate; active → grace → suspended → restored; attribute validation and vendor isolation; webhook forgery, duplicates, pending |
| `orders` (8) | multi-vendor split and ledger; overselling; commission only when approved; expiry and late payment; isolation; payout after delivery, hold and approval; refunds; vendor cancellation |
| `quotes` (3) | consent, encryption, access limits (declined vendor and admin can't read measurements); revisions and acceptance; expiry and purge |
| `providers` (8) | verification needs a confirmed rule, a source and evidence; expiry hides services, renewal restores; moderation; slot visibility without nested transactions; double-booking blocked by the database; holds; pay → confirm → complete → payout with a balanced ledger; early and late cancellation refunds |
| `subscriptions` (8) | vendor and provider plans, renewal, grace, suspension and restore, future tiers inactive, FX conversion stored per charge |
| `notifications` (10) | channels, templates, preferences and consent, unsubscribe, dedupe, hourly cap, skipped without keys |
| `payments-engine` (11) | seeded inactive proposals and Super Admin activation; overrides, stored line rate and effective dates; service commission; proportional refund share; split routing payload and settlement; custom items never split; live-key gate; partial refund with recovery netting; dispute hold and lost dispute; settlement day, minimum and acceptance gate; manual payout under live keys; ledger reversal |
| `bookings-reviews` (9) | reschedule by agreement keeps the payment; race with another booking lapses the request; minimum notice and maximum moves; one review per completed booking, contact details refused, reports hide and moderators restore, averages; pre-moderation and review window; product review only after delivery, once per line, product average; licence revocation suspends; vendor document reminders and expiry flag; KRA PIN format |
| `support-customers` (6) | Support role holds only `support.manage`; ticket lifecycle with internal notes hidden by RLS; customer isolation, open-ticket limit, complaint priority; escalation notifies the right team; customer search, notes, suspend (signs out) and reactivate; admin accounts protected |
| `analytics` (3) | Nairobi-day presets and bucket sizes; custom range validation; only paid orders counted, buckets sum to totals, product breakdown, permission |
| `admin` (8) | commission activation (Super Admin); replacing and retiring rules; settings ranges and audit; plan price; roles only for existing accounts and never removing the last super admin; featuring only live items; unsafe banner links rejected; notifications never marked sent without a sender, retry with backoff; CSV formula neutralisation; reports need finance access |

## E2E tests (`tests/e2e`)

`marketplace.spec.ts` runs against `next start` with a fresh embedded database and an admin made by
`npm run db:create-admin` (credentials passed as `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`, never committed):

1. Signed-out visitors are sent to sign in for admin and provider pages; the CSV export returns 401.
2. Full provider journey in three browsers: a provider applies with a licence → not public → admin confirms the
   licence rule, verifies the licence with source and evidence, verifies the provider → provider adds a service and
   opening hours → admin approves → the public profile shows regulator, number and expiry → search finds the service →
   a customer picks a slot and books → **with no payment keys the booking stops with "Payments are not configured yet"**
   and no paid booking appears. No page errors in any browser.
3. Admin screens (overview, settings, team, content, analytics, finance, bookings) render; no commission rule exists by
   default; the monthly CSV downloads with GMV and platform income in separate columns.

`phase1.spec.ts`: shop front, company page (hero, divisions, founder), division themes, reduced motion, mobile menu,
skip link, about, contact links, YouTube loads only after play, old platform URLs redirect to the marketplace.

```bash
npm run build
BM_ADMIN_PASSWORD=… PGLITE_DIR=/tmp/e2e npm run db:create-admin -- --email e2e-admin@example.test --name "E2E Admin"
ALLOW_EMBEDDED_DB=1 PGLITE_DIR=/tmp/e2e STORAGE_DIR=/tmp/e2e-files FILE_ENCRYPTION_KEY=… npx next start -p 3100 &
E2E_ADMIN_EMAIL=e2e-admin@example.test E2E_ADMIN_PASSWORD=… npm run e2e
```

`CHROME_PATH` points Playwright at an installed Chrome when its own browser can't be downloaded.

## Bugs the tests caught in this pass

Master implementation pass:
- Accepting a reschedule whose time had just been taken threw inside the transaction, so the "lapsed" mark rolled
  back and the request stayed open. The conflict is now reported after commit.
- A permission check inside a service transaction deadlocked (`acceptItem`); checks now run before.
- Admin and account menus widened pages on phones (grid track sized to the menu); found in screenshots.
- Two provider form fields were both labelled "Registration number"; found by the e2e journey.

Phase 8:

- The booking page hung: slot lookup opened a service transaction inside a user transaction (deadlock on one
  connection). Fixed; covered by a new integration test.
- Forms cleared everything typed when the server returned a validation error. Fixed in `ActionForm`.
- The service form marked "Town" optional although in-person services require it.
- A seeded 0% placeholder commission rule appeared as a proposal awaiting approval. Removed (migration 0010).

## Not covered

- Real Paystack sandbox, Resend, Africa's Talking, WhatsApp Cloud and exchange-rate API calls (no network access from
  the build environment). Each adapter is tested against the documented request and response shapes only.
- Concurrency under real load (tests run on one connection; correctness relies on row locks, conditional updates and
  the booking exclusion constraint).
- Automated accessibility audit (axe) and visual regression snapshots.
