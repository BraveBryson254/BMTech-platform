# Pre-launch technical audit

Date: 3 December 2026. Scope: the master implementation prompt, Parts 1–12 (the supplied file ends mid-sentence in Part 12;
anything after that was not received). Every finding below was checked against the code and schema, not only against
`KNOWN_LIMITATIONS.md`.

## 1. Baseline (what already works, verified)

| Area | Implementation | Evidence |
|---|---|---|
| Frontend | Next.js 16 App Router, server components, server actions, no client-side trust | `src/app/**` |
| Backend | Server modules per domain (`src/server/*`), zod validation, typed errors | `src/server/validation.ts`, `errors.ts` |
| API | Route handlers for webhooks, cron, files, CSV reports | `src/app/api/**`, `docs/API_DOCUMENTATION.md` |
| Auth | Argon2 passwords, hashed session tokens in httpOnly cookies, rate-limited sign-in | `src/server/auth/*` |
| Authorization | Permission-based admin roles; Postgres row-level security under `asUser` | `0008_rls.sql`, `guards.ts` |
| Database | 10 forward-only SQL migrations, applied in order, checksummed | `db/migrations`, `src/server/db/migrate.ts` |
| Payments | Paystack adapter behind `PaymentProvider`; HMAC webhooks re-verified with the API; `applyResult` is the only path to paid; reconciliation job | `src/server/payments/*` |
| Ledger | Double-entry, append-only (update/delete refused by trigger), per-transaction zero sum | `commerce.ledger_entries` |
| Vendors | Application, documents (private, encrypted), approval, $10 subscription with grace and suspension | `src/server/vendors/*` |
| Providers | Application, licence verification against confirmed rules with source and evidence, expiry job | `src/server/providers/*` |
| Bookings | Slots from availability; double booking blocked by a Postgres exclusion constraint; holds; refunds | `bookings.ts`, `0006` |
| Quotations | Consent, encrypted measurements, access log, purge | `src/server/quotes/*` |
| Tests | 82 unit/integration, 23 e2e, typecheck, lint, build | `docs/TESTING.md` |

## 2. Findings

Each finding: **current → deficiency → root cause → files → dependencies → solution → regression risk → tests.**

### F1. Script Content-Security-Policy missing (Part 7)
- **Current:** CSP limits frame-ancestors, base-uri, object-src, form-action only. One inline boot script in the root layout.
- **Deficiency:** no `script-src`, `default-src`, `connect-src`, `style-src`, `img-src`, `font-src`. Injected script would run.
- **Root cause:** pages are partially prerendered (`cacheComponents`), and Next.js can only attach nonces to pages rendered per request.
- **Files:** `next.config.ts`, `src/app/layout.tsx`, new `src/proxy.ts`.
- **Dependencies:** none external.
- **Solution:** per-request nonce in `proxy.ts`; `script-src 'self' 'nonce-…' 'strict-dynamic'`; `style-src 'self' 'nonce-…'` with `style-src-attr 'unsafe-inline'` (React style attributes; documented necessity, no script risk); `img-src 'self' data: blob:`; `connect-src 'self'`; `frame-src https://www.youtube-nocookie.com`; turn off `cacheComponents` so every page renders per request. `unsafe-eval` only in development.
- **Regression risk:** pages slower (no static shell); Suspense boundaries stay; any inline script without a nonce breaks.
- **Tests:** e2e asserts the header on pages and that no CSP violations are logged across sign-in, booking, admin, video embed.

### F2. No password reset or email verification (Parts 6, 7)
- **Current:** register and sign-in only. Notification events "email verification" and "password reset" can't exist.
- **Root cause:** not built.
- **Files:** `src/server/auth/*`, `src/app/(auth)/*`, new migration (`auth_tokens`, `users.email_verified_at`).
- **Solution:** single-use hashed tokens (30 min reset, 48 h verify), rate limited; reset signs out all sessions; responses never reveal whether an email exists.
- **Risk:** low. **Tests:** token single use, expiry, enumeration-safe response, sessions revoked.

### F3. Providers pay no subscription (Part 4)
- **Current:** `commerce.subscriptions.vendor_id` is required and unique; providers are listed on verification alone; earlier rule "providers are not charged".
- **Deficiency:** Part 1.2 approves $10/month for professional providers too.
- **Root cause:** schema and entitlement function were vendor-only by design.
- **Files:** migration, `src/server/vendors/subscription.ts` → generalised `src/server/subscriptions/*`, `app.provider_listable`, provider dashboard, admin subscriptions.
- **Solution:** subscriptions get a subject (`vendor_id` xor `provider_id`); plan has `audience` and `tier`; `app.provider_listable` adds the same active/grace test as vendors. Existing provider listings get a pending subscription. Future tiers (basic/professional/premium) stored inactive. Cancellation at period end, reactivation, history.
- **Risk:** high — verified providers disappear from search until they subscribe. Mitigated by a launch setting `subscriptions.providers_required` (on by default per the approved decision) and an admin exemption flag, as for BMTech's own store.
- **Tests:** provider listable only while active/grace; grace → suspended → restored; bookings already made are kept.

### F4. Exchange rates are manual only (Part 5)
- **Current:** `fx_rates` holds one row per pair, overwritten on change; no source, margin or history. Subscription invoices store the rate used.
- **Deficiency:** no API, no history, no margin, no fallback, override not separately audited.
- **Files:** migration (`fx_rate_history`, settings), new `src/server/fx/*`, finance page, jobs.
- **Solution:** provider adapters (ExchangeRate-API v6 with key, open.er-api.com without key, manual); `fx-refresh` job; each fetch stored with source and timestamp; effective rate = manual override if active, else latest API rate if fresher than `fx.max_age_hours`, else fallback per `fx.fallback` (`last_known` or `block`); margin in bps applied on conversion; rate locked on the invoice/order at confirmation. Display, checkout, processing and settlement currencies kept as separate settings; Kenya = KES for all four.
- **Risk:** medium — subscription charging reads the new resolver. **Tests:** override beats API, stale API falls back or blocks, margin, history never rewritten, locked invoice rate unchanged after a new rate.

### F5. Commission engine lacks services, effective dates and super-admin control (Part 3.4)
- **Current:** rules by default/category/vendor for products; providers use a single setting (0 bps); finance proposes, `settings.manage` approves.
- **Deficiency:** no service-category or provider overrides, no quotation scope, no effective dates, activation not limited to Super Admin, no commission report.
- **Files:** migration, `src/server/admin/settings.ts` → `src/server/commission/*`, `checkout.ts`, `bookings.ts`, `quotes.ts`, admin settings page.
- **Solution:** scopes `default | category | vendor | service_category | provider | quotation`; `effective_from`/`effective_to`; resolution picks the most specific active rule in effect at the transaction time; the rule id and rate are stored on the order line/booking so history never changes. Proposed rates from Part 3.4 seeded as **inactive proposals**; only `super_admin` activates. Commission excludes delivery, tax and discounts; partial refunds reverse commission proportionally.
- **Risk:** medium — checkout pricing path. **Tests:** precedence, effective dates, historical orders unchanged after a new rate, proportional refund.

### F6. One payment route; no routing engine (Part 3.1)
- **Current:** everything is collected by BMTech's Paystack account and paid out later (ADR-006, legal review pending).
- **Deficiency:** no split payments; no configurable routing; nothing stops live collection before legal approval.
- **Files:** new `src/server/payments/routing.ts`, Paystack adapter (subaccounts, `split`), checkout, bookings, quotes, migration (`payment_routes`, subaccount codes, `payment_intents.route`).
- **Solution:** routing table keyed by transaction type and category → `split` or `controlled`; split only when the vendor has a Paystack subaccount, `payments.split_enabled` is on and the provider supports the currency; controlled settlement only when `payments.controlled_settlement_approved` is on **or** the keys are test keys. Otherwise checkout refuses with a clear message. Custom/quoted items, repairs and booking deposits always route controlled.
- **Risk:** high (payment path). **Tests:** route selection matrix; split initialize payload; refusal in live mode without approval; ledger for split (vendor share settled by provider, never paid out again).

### F7. Ledger lacks fee, tax, discount, chargeback and adjustment accounts; no entry status or author (Part 3.2)
- **Solution:** add accounts `delivery_income`, `discounts`, `tax_payable`, `chargebacks`, `adjustments`, `split_settled`; columns `status` (`posted`; corrections are reversing entries) and `created_by`; disputes table; Paystack `charge.dispute.*` webhooks open/close disputes and hold settlement.
- **Tests:** every transaction sums to zero; reversal entries; disputed items excluded from payouts.

### F8. Payouts daily, no threshold, no live gate, no dispute hold, custom orders not tied to acceptance (Part 3.3)
- **Current:** `build-payouts` runs daily after hold days; transfers are sent on approval.
- **Solution:** settings `payouts.schedule` (weekly, weekday), `payouts.min_minor`, `payouts.live_enabled`; builder runs only on the schedule; groups below threshold roll over; open disputes exclude items; quotation orders need `customer_accepted_at`; approval records the provider reference; with live disabled, approval marks the payout `approved` and stops before any transfer.
- **Tests:** weekly gate, threshold rollover, dispute hold, acceptance gate, no transfer without live flag.

### F9. Notifications: email only, no templates, preferences, consent, unsubscribe or dedupe (Part 6)
- **Current:** outbox with in-app + email (Resend); SMS/WhatsApp rows skipped.
- **Solution:** `SmsSender` (Africa's Talking) and `WhatsAppSender` (Cloud API, approved templates) behind a provider registry; template registry with per-channel text; `notification_preferences` (per category and channel) and `consents` (SMS/WhatsApp opt-in with timestamp and source); signed unsubscribe links; `dedupe_key` unique index; per-user hourly cap; delivery history on the account page.
- **Tests:** no send without consent; unsubscribe stops a category; duplicate suppressed; each adapter's request shape against a fake fetch.

### F10. Analytics are tables (Part 8)
- **Solution:** server-rendered SVG charts (no client chart library, CSP-safe), date presets (today, yesterday, 7/30/90 days, custom), summary tiles, product, service and financial sections from real records; empty and error states; existing CSV exports kept.

### F11. Customer and support administration not built (Part 9)
- **Current:** `support_tickets` and `ticket_messages` tables only; `customers.manage` and `support.manage` permissions unused; no support role.
- **Solution:** customer search/profile (orders, bookings, quotes, payments, tickets, notes, suspend/reactivate with reason); support desk (create, assign, priority, category, status, internal notes, escalation, complaints, disputes, resolution); new `support` role with `support.manage` only; agents see assigned tickets and the minimum customer context; no verification documents or finance controls.

### F12. Reviews not built (Part 10)
- **Current:** `reviews` table exists (one per booking/order item), no screens.
- **Solution:** review after `completed` booking only; one per booking (unique index exists); moderation status (`pending`, `published`, `hidden`), visibility setting (auto-publish or moderate first), reports with reasons, provider average recalculated on change, product reviews kept separate.

### F13. Rescheduling not built (Part 11)
- **Solution:** `booking_reschedule_requests` (requested slot, initiator, status, decided by); accept moves the booking's slot in place under a row lock, so the exclusion constraint rejects clashes and payments stay attached; history in `booking_events`; deadline `bookings.reschedule_cutoff_hours`.

### F14. Verification statuses and vendor document expiry (Part 12)
- **Current:** providers have `unverified → pending_verification → under_review → verified/rejected/suspended/licence_expired/renewal_pending`; vendor documents have no expiry; no revocation for providers.
- **Solution:** map to the required `PENDING → UNDER REVIEW → VERIFIED → EXPIRED / SUSPENDED / REJECTED` labels in the UI (existing values kept to avoid breaking data); add `revoked`; vendor documents get `expires_on` and reminders; KRA PIN validated when given.
- **Regulators:** KHPOA (Kenya Health Professions Oversight Authority) recognised orthopaedic technologists for registration and licensing (reported by Health Business, 2024). Added to the orthotist/prosthetist licence rule as a **researched source awaiting admin confirmation**; nothing is verifiable until an admin confirms the rule.

### F15. Smaller issues
| Issue | Fix |
|---|---|
| Account suspension enforced at session level only; no admin UI | F11 |
| Booking hold lingers ~15 min when checkout init fails | release the hold on init failure |
| No review or reschedule notification templates | F9 templates |
| Commission approval rule (two people) conflicts with "Super Admin controls activation" | super admin activates; proposer may be anyone with finance.manage |

## 3. Decisions needing BMTech (implementation proceeds with safe defaults)

| Decision | Default until decided |
|---|---|
| Legal basis for controlled settlement (holding funds) | Off in live mode; works with test keys |
| Paystack split approval and vendor subaccounts | Off |
| Live payouts | Off: approval records, no transfer |
| Proposed commission rates | Seeded as inactive proposals |
| Mapping of service categories to "rehabilitation", "home healthcare", "repairs" | Proposals attached to the closest seeded categories; editable |
| SMS sender ID, WhatsApp templates | Channels skipped until keys and approved templates exist |
| Exchange-rate provider and margin | Provider `manual`, margin 0 |

## 4. Implementation plan (order)

1. Security: CSP with nonces, password reset, email verification.
2. Subscriptions for vendors and providers; future tiers inactive; reporting.
3. FX engine.
4. Commission engine, payment routing, ledger accounts, disputes, weekly payouts.
5. Notifications: adapters, templates, preferences, consent, unsubscribe, dedupe.
6. Reviews, rescheduling, verification status and document expiry.
7. Admin: customers, support, disputes, roles; visual analytics.
8. Full test pass, documentation, configuration checklist.

Each step ships with its migration (forward-only, additive; existing rows backfilled) and tests, and the full suite must
pass before the next step.

## 5. Traceability matrix

| ID | Requirement | Implementation | Verification |
|---|---|---|---|
| F1 | Part 7 CSP | `src/proxy.ts`, `layout.tsx`, `next.config.ts` | e2e `security.spec.ts` |
| F2 | Reset, verification | `auth/tokens.ts`, `(auth)/reset`, `(auth)/verify` | `integration/auth.test.ts` |
| F3 | 4.1–4.3 | `server/subscriptions/*`, `0011` | `integration/subscriptions.test.ts` |
| F4 | Part 5 | `server/fx/*`, `0011` | `integration/fx.test.ts` |
| F5 | 3.4 | `server/commission/*`, `0012` | `integration/commission.test.ts` |
| F6 | 3.1, 3.5 | `payments/routing.ts`, `payments/provider.ts` | `integration/routing.test.ts` |
| F7 | 3.2 | `0012`, `payments/ledger.ts`, disputes | `routing.test.ts`, `orders.test.ts` |
| F8 | 3.3 | `orders/payouts.ts` | `integration/payouts.test.ts` |
| F9 | Part 6 | `server/notifications/*`, `0013` | `integration/notifications.test.ts` |
| F10 | Part 8 | `admin/analytics.ts`, `components/charts/*` | `admin.test.ts`, e2e admin |
| F11 | Part 9 | `server/admin/customers.ts`, `server/support/*` | `integration/support.test.ts` |
| F12 | Part 10 | `server/reviews/*` | `integration/reviews.test.ts` |
| F13 | Part 11 | `providers/reschedule.ts` | `providers.test.ts` |
| F14 | Part 12 | `0013`, provider/vendor onboarding | `providers.test.ts`, `vendors.test.ts` |

Section 6 replaces the planned paths above with what was actually built.

## 6. Final traceability (as built, 3 Dec 2026)

| ID | Implementation | Migration | Verification |
|---|---|---|---|
| F1 | `src/proxy.ts`, `src/app/layout.tsx`, `next.config.ts` (ADR-013) | — | e2e `security.spec.ts` |
| F2 | `src/server/auth/tokens.ts`, `(auth)/forgot-password`, `reset-password`, `verify-email` | `0011` | `integration/notifications.test.ts` |
| F3 | `src/server/subscriptions/index.ts`, `SubscriptionPanel` (ADR-015) | `0012` | `integration/subscriptions.test.ts`, e2e journey (unpaid provider hidden) |
| F4 | `src/server/fx/*` (ADR-016) | `0012` | `integration/subscriptions.test.ts` (override, API refresh, stale fallback or block) |
| F5 | `src/server/commission.ts`, `src/server/admin/settings.ts` (ADR-017) | `0013`, seed | `integration/payments-engine.test.ts` |
| F6 | `src/server/payments/routing.ts`, `provider.ts`, `intents.ts` (ADR-014) | `0013` | `payments-engine.test.ts` (split payload, custom never split, live-key gate) |
| F7 | `src/server/payments/ledger.ts`, `disputes.ts`, `orders/refunds.ts` | `0013` | `payments-engine.test.ts` (partial refund, recovery, dispute, reversal) |
| F8 | `src/server/orders/payouts.ts`, `orders/fulfilment.ts` | `0013` | `payments-engine.test.ts`, `orders.test.ts`, `providers.test.ts` |
| F9 | `src/server/notifications/*`, unsubscribe route | `0011` | `integration/notifications.test.ts` |
| F10 | `src/server/admin/analytics.ts`, `src/components/charts/Charts.tsx`, `admin/analytics` | — | `integration/analytics.test.ts`, e2e admin screens, desktop and mobile screenshots |
| F11 | `src/server/admin/customers.ts`, `src/server/support.ts`, `admin/customers`, `admin/support`, `account/support` (ADR-018) | `0015` | `integration/support-customers.test.ts`, e2e admin screens |
| F12 | `src/server/reviews.ts`, `admin/reviews`, provider profile | `0014` | `integration/bookings-reviews.test.ts` |
| F13 | `src/server/providers/reschedule.ts`, `BookingPanels.tsx` | `0014` | `bookings-reviews.test.ts` |
| F14 | `providers/onboarding.ts` (revoke, specialty, practising number), `vendors/onboarding.ts` (KRA PIN, document expiry) | `0014` | `bookings-reviews.test.ts` |
| F15 | hold release on failed checkout start; admin suspension UI; review and reschedule templates; Super Admin activation | `0013`–`0015` | as above |

Open after this pass: product reviews have server rules and tests but no screens; everything listed under
"Waiting on BMTech" in KNOWN_LIMITATIONS stays switched off until decided.
