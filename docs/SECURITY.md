# Security

## Principles applied

- **Server-side authorisation only.** Every server action and route checks identity and permission in `src/server`
  (`requireViewer`, `requirePermission`, vendor and provider membership). Hidden buttons are a convenience, never the control.
- **Database-enforced isolation.** Reads for a person run under Postgres roles `bm_user`/`bm_anon` with row-level
  security on every `public` table (48 tables, 72 policies). Column grants hide private columns (emails, phone numbers,
  legal names, document ids). `commerce`, `clinical` and `audit` have no grants to those roles at all.
- **Vendors and providers see only their own records.** Policies check membership tables; tests cover cross-vendor
  access to orders, quotes, products and documents.
- **Payments**: card data never touches BMTech; checkout happens on Paystack's page. Payment state changes only through
  `applyResult` after the provider's API confirms it, from a signed webhook or reconciliation. The browser's return
  page only displays status. Live keys are refused unless `PAYMENTS_LIVE_APPROVED=1`.
- **Secrets** are environment variables only (see DEPLOYMENT.md). Nothing secret is sent to the browser; there are no
  `NEXT_PUBLIC_` secrets.

## Documents and clinical data

- Vendor documents, licences, qualifications, verification evidence, quote documents and quote measurements are
  encrypted with AES-256-GCM (`FILE_ENCRYPTION_KEY`) before storage. None has a public URL.
- `/files/[id]` streams a private document only after checking the requester: the owner's team, the relevant verifier,
  or (for quote documents) a vendor whose request is still open. Every clinical read is written to `clinical.access_log`.
- Admins see quote metadata but not measurements.
- Quote documents and measurements are purged after `quotes.document_retention_days` (default 180).
- An uploaded licence is a claim: it shows as "submitted" until an admin records where they checked and what they found.

## Accounts

- Passwords: scrypt with per-user salt, minimum length enforced; sessions are random 32-byte tokens stored hashed,
  in `httpOnly`, `sameSite=lax`, `secure` (production) cookies.
- Rate limits (Postgres-backed, shared across instances): sign-in per IP and per email, registration per IP,
  checkout, booking holds, quote requests, vendor and provider applications per account.
- The last super admin can't be removed, and nobody can remove their own super admin role.

## Headers (`next.config.ts`)

HSTS (2 years), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy` (camera, microphone, geolocation and payment off), `X-Frame-Options: DENY`, and a CSP with
`frame-ancestors 'none'`, `base-uri 'self'`, `object-src 'none'`, `form-action 'self' https://checkout.paystack.com`.
A full script CSP isn't set yet (see KNOWN_LIMITATIONS).

## Webhooks and jobs

- Paystack webhooks: HMAC-SHA512 signature over the raw body, deduplicated by event key, then re-verified with the
  Paystack API before anything changes. A failed handler removes the dedupe row so Paystack's retry is processed.
- `/api/cron/<job>` requires `Authorization: Bearer $CRON_SECRET` (at least 24 characters, compared in constant time).
- CSV exports neutralise spreadsheet formulas (cells starting `=`, `+`, `-`, `@`).

## Role matrix

| Permission | Super admin | Operations | Verifier | Finance | Content | Support |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| admins.manage (grant and revoke roles) | ✓ | | | | | |
| audit.view | ✓ | | | | | |
| settings.manage (settings, plan price; routing switches need Super Admin) | ✓ | | | | | |
| finance.manage (refunds, payouts, FX rates, propose commission) | ✓ | | | ✓ | | |
| finance.view (finance, subscriptions, analytics, CSV) | ✓ | ✓ | | ✓ | | |
| orders.manage (orders, quotations, bookings) | ✓ | ✓ | | ✓ | | |
| vendors.review | ✓ | ✓ | ✓ | | | |
| providers.verify (licences, licence rules) | ✓ | | ✓ | | | |
| services.moderate | ✓ | ✓ | ✓ | | | |
| products.moderate | ✓ | ✓ | | | | |
| catalogue.manage | ✓ | ✓ | | | ✓ | |
| content.manage (banners, featured) | ✓ | | | | ✓ | |
| customers.manage (search, suspend, staff notes) | ✓ | ✓ | | | | |
| reviews.moderate | ✓ | ✓ | | | | |
| support.manage (support desk) | ✓ | ✓ | | | | ✓ |

Commission is proposed by finance and **activated only by a Super Admin** (ADR-017). Payment routing switches
(`payments.split_enabled`, `payments.controlled_settlement_approved`, `payouts.live_enabled`) are Super Admin only.
Suspending an admin account needs a Super Admin; nobody can suspend themselves. The Support role sees tickets and the
requester's name and contact details, nothing else (ADR-018).

Non-admin roles come from membership: **customer** (any account), **vendor member** (owner or staff of a vendor;
only the owner changes payout details), **provider member** (same, for a provider).

## Before launch

- Legal and data-protection review (Kenya Data Protection Act 2019) of clinical data handling, retention and consent.
- Legal review of collect-then-payout (ADR-006).
- Penetration test against the staging deployment.
