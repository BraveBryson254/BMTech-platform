# Changelog

Newest first. Each entry lists what changed and how it was verified.

## 2026-12-06 — Video library (YouTube and TikTok)

- Admin → Videos: paste a YouTube (video or Short) or TikTok address, add a title, short description and topic (device guides, first aid, rehabilitation, care at home, about BMTech), optionally link a category, publish or hide, reorder, remove. Only the platform and video id are stored (migration 0019, `videos`; public can read published rows only).
- Knowledge Hub (/knowledge) shows the library with topic filters and a note that videos are for learning, with Kenya's emergency numbers 999 and 112. "Videos & guides" added to the header.
- Category pages show videos linked to that category, to categories inside it, or to the ones above it.
- Players load nothing from YouTube or TikTok until the visitor presses play; YouTube plays from youtube-nocookie.com, TikTok from its official embed player (CSP frame-src now allows https://www.tiktok.com).
- TikTok share links (vm.tiktok.com) are refused with an explanation, since they hide the video number.
- Storage errors now include Supabase's reason; `sb_secret_` keys are sent in the apikey header only. The photo upload script ignores a byte-order mark in photos.json (Windows PowerShell adds one).
- Tests: `tests/unit/video.test.ts`, `tests/integration/videos.test.ts`; full suite 154/154; production build passes; pages checked at desktop and phone widths.

## 2026-12-06 — Category photos, better category pages, bulk product actions

- Category photos now appear on category pages as a banner, and subcategories without their own photo use their department's. Admin can add a photo credit per category (migration 0018, `categories.image_credit`); the credit shows under the photo and on home tiles.
- Category pages: subcategories shown as picture cards; when a category has no listings, the filters are replaced by a short explanation, a quotation button (the category is preselected on the quote form) and cards for related categories.
- `npm run categories:photos -- --dir <folder> --email <admin email>` uploads category photos and credits from a folder with a photos.json, through the same checks as Admin. Refuses to run without the Supabase storage settings so photos never land on the local disk by mistake.
- Category photos are now stored 4:3 (was a 16:6 strip, which cut off most of the subject on tiles and banners). Photos uploaded before this keep their old crop until re-uploaded.
- Product cards now fill their grid column (they were shrinking to their text width).
- Bulk actions: vendors can tick products to submit for approval, publish or unpublish; admins can approve ticked pending products. Each product goes through the same checks as one at a time, and any that can't be done are listed with the reason. Bulk approval sends one notification per vendor. Tests: `tests/integration/bulk.test.ts`.
- Verified: 141/141 tests (one unrelated timing failure on a first run, passed on rerun); tsc and eslint clean; production build checked in a browser at desktop and phone widths with 7 Commons photos and 124 imported products.

## 2026-12-06 — Command-line product import

- `npm run import:products -- --file Products.csv --email <vendor email> [--dry-run]` imports a product CSV into that user's vendor catalogue as drafts, using the same validation as `/vendor/products/import`. Needs `DATABASE_URL`. Re-running is safe: existing SKUs are reported and skipped.
- Boolean category details in CSVs (`attr.fitting_required` and similar) now accept yes/true/1 as well as on.
- Verified: 124-row catalogue imported into a fresh Postgres 16 database (124 created, 0 failed; re-run: 0 created, 124 reported as duplicate SKUs); 138/138 tests; tsc clean.

## 2026-12-06 — Google sign-in, chromatic geometry, product import

- Google sign-in (OpenID Connect, authorization code + PKCE, state and nonce). Hidden until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. Links a Google account to an existing user only by a Google-verified email; new accounts are verified customers with no password until one is set by reset. Migration 0017 (`user_identities`, server-only: no grants to request roles). Tests: `tests/integration/google.test.ts`.
- Home: outlined geometry with gradients drifting through the brand hues, and a turning colour wash on category tiles. CSS only; static under reduced motion; tile ink stays at least 5.5:1 on every wash colour.
- Vendor bulk import (`/vendor/products/import`): a CSV of products with KES prices becomes drafts through the same validation as the form; bad rows are reported, the rest still load. Template at `/vendor/products/import/template`. Tests: `tests/integration/import.test.ts`.
- Uploads: server actions now accept 4 MB (Next.js default was 1 MB, which refused most phone photos). Image and document caps lowered from 8/10 MB to 4 MB to match Vercel's 4.5 MB request limit; form hints updated.
- Verified: 138/138 unit and integration tests; 15/15 desktop browser tests on real Postgres 16, no server errors; tsc and eslint clean.

## 2026-12-06 — First live deploy fixes

- Migration 0016: quote_groups vendor policy moved into a security definer function. Real Postgres rejected the quote_groups ↔ quote_requests policy cycle as infinite recursion (the embedded test database did not), which broke /account for every signed-in user. Verified on Postgres 16: every RLS table now reads cleanly as bm_user; customer, vendor and stranger visibility unchanged.
- Postgres driver: json/jsonb parameters were encoded twice on real Postgres (every value stored as a JSON string, e.g. settings `false` -> `"false"`). The driver now passes pre-serialised text through. Audit rows written before the fix keep their original form (append-only).
- Verified end to end on real Postgres 16 with a non-superuser owner, as on Supabase: 15/15 desktop browser tests pass, no server errors, every RLS table readable as bm_user.
- Vercel must use the Supabase transaction pooler (port 6543). The session pooler caps clients at the pool size (15), which serverless instances exhaust.

## Master implementation pass (pre-launch audit F1–F15)
Built against `docs/PRE_LAUNCH_TECHNICAL_AUDIT.md`. Approved decisions applied as given; anything needing BMTech, Paystack
or legal sign-off ships switched off (see "Waiting on BMTech" in KNOWN_LIMITATIONS).

- **Security (F1, F2):** per-request CSP with nonces (`src/proxy.ts`, ADR-013); password reset and email verification with
  single-use hashed tokens. Migration `0011`.
- **Notifications (F9):** email (Resend), SMS (Africa's Talking) and WhatsApp (Cloud API) adapters; templates; per-person
  preferences and marketing consent; signed one-click unsubscribe; dedupe keys; hourly cap per person. A channel without
  keys is recorded as skipped, never as sent.
- **Subscriptions (F3):** vendor and provider plans at $10/month, 7-day grace, one active plan with future tiers stored
  inactive. Unpaid providers aren't listed (setting `subscriptions.providers_required`). Accounts and history are never
  deleted when a subscription lapses. Migration `0012`.
- **Exchange rates (F4):** automatic refresh (`exchangerate_api` or `open_er_api`) with manual override, margin, maximum
  age and a fallback policy; every converted amount stores the rate used, so history is never recalculated.
- **Commission (F5):** category, vendor, quotation, service-category and provider rules with effective dates; the 12
  proposed rates are seeded **inactive**; only a Super Admin can activate. The rate and rule used are stored on each order
  line and booking, so changing a rule never changes history.
- **Payment routing (F6):** platform, controlled and Paystack-split routes. Split needs the setting, no custom items and a
  subaccount for every vendor; controlled settlement is refused with live keys until `payments.controlled_settlement_approved`.
  ADR-014.
- **Ledger (F7):** fee, tax, discount, chargeback and adjustment accounts; entry author and reversal links; reversal
  instead of edits. Partial refunds reverse commission proportionally; already-paid shares become recoveries netted
  from the next payout. Card disputes are recorded from webhooks or by finance and hold payouts.
- **Payouts (F8):** weekly settlement day (configurable), minimum amount with roll-over, customer acceptance required for
  custom and quotation items, dispute hold. With live keys and `payouts.live_enabled` off, approval records only and
  finance records the manual payment reference. Migration `0013`.
- **Reviews (F12):** from completed bookings and delivered order lines only; one each; review window; links, emails and
  phone numbers refused; post- or pre-moderation; three reports hide a review; moderation queue; averages count published
  reviews only.
- **Rescheduling (F13):** either side proposes a new time; the other accepts or declines; minimum notice, maximum moves
  and an answer deadline; the payment carries over; a proposed time taken by someone else lapses the request.
- **Verification (F14):** licence specialty and practising number; revocation suspends the provider at once; KRA PIN
  format check; vendor document expiry dates with reminders at 30 and 7 days and an admin flag (no automatic
  suspension). Migration `0014`.
- **Customers and support (F11):** customer search, profile with orders, bookings, quotations and tickets, suspend and
  reactivate with a reason (signs the person out), staff notes. Support desk with priority, assignment, internal notes,
  escalation to operations, finance, verification or account teams, and written resolutions. New **Support** role holds
  `support.manage` only. Customers get "Help & support" and a "Get help" link on each order and booking. Migration `0015`.
- **Analytics (F10):** date presets and custom range in Nairobi days; money, products and services sections; trend
  lines with hover, stacked platform income, ranked categories, products, service categories and providers; every chart
  has a table view and an empty state. Palette validated for colour-blind safety in dark and light themes.
- **Fixed along the way:** booking hold lingered after a failed checkout start; a rescheduled request wasn't lapsed when
  its time was taken (the lapse rolled back with the error); admin and account menus made phones scroll sideways;
  two provider fields shared the label "Registration number".
- Tests: 129 Vitest tests in 18 files; e2e 27 pass, 5 skipped by design; typecheck, lint and build clean.

## Phase 8: admin operations, notifications, analytics, hardening
- Admin overview with real counts and the queues that need the signed-in admin.
- Settings: timings and limits with ranges, notification channels, vendor plan price; all audited.
- Commission approval: finance proposes, a different person with settings access approves (a super admin may approve
  their own). Approving replaces the active rule for the same target; rules can be switched off. No rule is seeded.
- Admin team: grant roles to existing accounts, remove roles; the last super admin can't be removed.
- Banners (scheduled, safe links only, wide image) and featured items (only live items, dropped automatically when not live).
- Notification delivery job with a Resend email adapter: in-app always; email retried with backoff; channels without a
  provider are marked skipped, never sent.
- Analytics: 12-month table by currency keeping GMV, booking payments, platform income, vendor and provider earnings,
  refunds and payouts apart; CSV exports with formula neutralisation (`/api/admin/reports/*`, `finance.view`).
- Security headers (HSTS, nosniff, referrer, permissions, frame denial, CSP frame-ancestors/form-action); rate limits on
  checkout, booking holds, quote requests and applications.
- Forms keep what was typed when the server returns an error; they reset only on success.
- Fixed: booking page hang (nested transactions in slot lookup); service "Town" wrongly marked optional;
  0% placeholder commission rule removed (migration 0010).
- Migration `0010_admin_ops.sql`. Tests: `tests/integration/admin.test.ts` (8), browser journey `tests/e2e/marketplace.spec.ts` (3).
  Suite 82/82, e2e 23 pass / 5 skipped by design, lint and build clean.
- Docs rewritten: ARCHITECTURE, DATABASE_SCHEMA (ERD), API_DOCUMENTATION, SECURITY (role matrix), DEPLOYMENT (env, jobs),
  PAYMENT_INTEGRATION, TESTING, ADMIN_GUIDE.

## Phase 7: providers, licence verification, services, bookings
- Provider application (individual or organisation) with encrypted licence and qualification documents. Licence rules per
  profession and country; research-seeded rules are marked "needs confirming" and block verification until an admin confirms them.
- Licence verification records where the admin checked, what they found and an optional evidence file. An uploaded certificate is
  never treated as proof. Expired licences can't be verified; a new verified licence supersedes the old one.
- Daily `licences` job: reminders before expiry; on expiry the licence and provider move to expired and regulated services
  disappear from search, the directory and booking. A verified renewal restores them.
- Services: provider-defined, category must match the profession, moderated before going live; pause and resume.
- Availability (weekly hours, closed dates), 14-day slot generation with a 2-hour lead, Nairobi time.
- Bookings: slot hold, payment through the shared payment core, a DB exclusion constraint against double booking, hold expiry
  (`expire-holds` job), provider confirm/decline/complete/no-show, customer cancel (automatic refund more than 24h ahead,
  finance review later), late-payment handling.
- Provider payouts reuse the payout engine (`payouts.hold_days_after_service`); provider commission is 0 by default and configurable.
  The $10 subscription is not charged to providers.
- Screens: `/join/provider`, `/provider` (overview, licences, renewal), `/provider/services(/new, /id)`, `/provider/availability`,
  `/provider/bookings(/id)`, `/provider/payouts`, `/services`, `/services/[slug]`, `/providers`, `/providers/[slug]`
  (shows the verified licence's regulator, number, expiry and check date), `/account/bookings(/id)`, `/admin/providers(/id)`
  (queue, licence rules, evidence forms, verification history), `/admin/services`, `/admin/bookings`, `/search` (products,
  services and providers together).
- Finance page now includes booking refunds, provider payouts and provider earnings.
- Migration `0009_provider_payouts.sql`. Tests: `tests/integration/providers.test.ts` (7). Suite 73/73, typecheck and build clean.

## Phase 6: quotations
- Quote requests to up to three vendors, optional measurements and documents (consent required; encrypted; retention-dated).
- Vendors see only requests sent to them; access to documents ends when they decline. Admins see metadata, not measurements.
- Quote revisions, clarification messages, acceptance → single-vendor order paid through checkout; other vendors' quotes close.
- `quotes` job: expires stale requests and quotes, purges clinical data past retention.
- Tests: `tests/integration/quotes.test.ts` (3).

## Phase 5: cart, checkout, orders, refunds, payouts
- Multi-vendor cart page with save-for-later, per-seller delivery and live availability checks.
- Checkout (`/checkout`) splits the cart into one order with a part per vendor. Prices, delivery and
  commission are read from the database at that moment. Stock is reserved with a conditional decrement,
  so concurrent checkouts can't oversell. The first delivery address is saved for next time.
- Order payment handler: verified payment → paid, vendors notified, balanced ledger (GMV in clearing,
  vendor share in `vendor_payable`, commission in `platform_commission`, provider fee in `payment_fees`).
- Unpaid orders expire after `orders.payment_window_minutes` and release stock (`expire-orders` job). A payment that
  lands after expiry re-reserves stock if it can, otherwise it is booked for a full refund.
- Vendor fulfilment flow (new → processing → ready → shipped). Delivery is confirmed by the customer or an
  admin, never by the vendor. A vendor cancellation releases stock and opens a full refund.
- Refunds: customer request → finance approval → provider refund → `refund.processed` webhook completes and
  reverses the ledger. Refunds are refused once a part has been paid out.
- Payouts: daily `build-payouts` job groups delivered parts past `payouts.hold_days_after_delivery` with no open
  refund. Finance approves → Paystack transfer → `transfer.success` marks paid. Failures release the orders.
- Vendor payout account (M-Pesa or bank), encrypted, owner-only, all members notified on change.
- Screens: `/cart`, `/checkout`, `/account/orders(/id)`, `/vendor/orders(/id)`, `/vendor/payouts`,
  `/admin/orders(/id)`, `/admin/finance` (refund and payout queues, exchange rates, GMV vs vendor earnings vs platform income).
- Commission engine: vendor rule, else nearest category rule, else default; inactive or unapproved rules never apply.
- Fixed: `/sell` read the plan price at build time (production build failure).
- Tests: `tests/integration/orders.test.ts` (8). Suite 63/63, typecheck clean, production build clean.

## Phase 4: vendors, products, $10 subscription
- Vendor application with encrypted documents; review (approve, request changes, reject, suspend, reinstate) with audit.
- Product editor with category attributes, variants, stock movements, images; moderation; publish only when approved and entitled.
- Subscription: USD 10 plan charged in KES at an admin-set rate (refused when no rate exists), Paystack checkout or saved card,
  renewal from the paid-up date, reminders → grace → suspension. Nothing is deleted.
- Payments core: provider interface, webhook signature + API re-verification, idempotent `applyResult`, reconciliation, double-entry ledger.
- Tests: `tests/integration/vendors.test.ts` (7).

## Phase 3: catalogue and storefront
- Category tree with inherited attributes, search (English + simple dictionaries, trigram, SKU, brand), facets, sort, pagination.
- Home, shop, category, product, store pages; private image route; cart service; sign-in and registration; account area.
- Tests: `tests/integration/catalogue.test.ts` (5).
