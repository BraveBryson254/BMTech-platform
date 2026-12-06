# Deployment

Target: **Vercel** (app) + **Supabase** (Postgres and Storage). No production deployment has been made.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes (production) | Supabase Postgres connection string (on Vercel: the transaction pooler, port 6543; the session pooler runs out of clients) |
| `DATABASE_POOL_MAX` | no | postgres.js pool size per instance, default 5 |
| `FILE_ENCRYPTION_KEY` | yes | 32 random bytes, base64. Encrypts private documents and payout numbers. **Back it up; losing it makes those files unreadable.** |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | yes (production) | Storage backend; server only |
| `SUPABASE_STORAGE_BUCKET` | no | Default `bmtech`; must be a private bucket |
| `NEXT_PUBLIC_SITE_URL` | yes | e.g. `https://bmtech.co.ke`; used for payment return links and email links |
| `GOOGLE_CLIENT_ID` | no | Google sign-in. With `GOOGLE_CLIENT_SECRET`, shows "Continue with Google". Register `<NEXT_PUBLIC_SITE_URL>/auth/google/callback` as the redirect URI |
| `GOOGLE_CLIENT_SECRET` | no | Server-only; never in client code |
| `PAYSTACK_SECRET_KEY` | for payments | `sk_test_…` in staging. Live keys are refused unless the next variable is set |
| `PAYMENTS_LIVE_APPROVED` | no | Set to `1` only after the founder approves going live |
| `PAYSTACK_API_BASE` | no | Override for testing |
| `CRON_SECRET` | yes | At least 24 random characters; the scheduler sends it as a Bearer token |
| `RESEND_API_KEY`, `EMAIL_FROM` | for email | Without them, emails are recorded as skipped (in-app notifications still work) |
| `AT_USERNAME`, `AT_API_KEY` | for SMS | Africa's Talking. Without them, SMS is recorded as skipped |
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` | for WhatsApp | Meta WhatsApp Cloud API. Business-initiated messages need approved templates on Meta's side |
| `EXCHANGERATE_API_KEY` | if `fx.provider` is `exchangerate_api` | Not needed for `open_er_api` or manual rates |
| `STORAGE_DIR`, `PGLITE_DIR`, `ALLOW_EMBEDDED_DB` | development only | Local disk storage and embedded database. `ALLOW_EMBEDDED_DB=1` lets `next start` use PGlite for local testing; never set it in production |

Generate secrets with `openssl rand -base64 32` (encryption key) and `openssl rand -hex 24` (cron secret).

## First deployment

1. Create the Supabase project, a private Storage bucket, and copy the connection string and service role key.
2. Set the variables above in Vercel (Production and Preview separately; Preview uses Paystack test keys).
3. Run migrations and reference data from a trusted machine:
   `DATABASE_URL=… npm run db:seed` (applies all migrations, then seeds).
4. Create the first super admin: `DATABASE_URL=… BM_ADMIN_PASSWORD=… npm run db:create-admin -- --email you@… --name "Full Name"`.
5. Deploy (`npm run build` runs on Vercel).
6. In Paystack, set the webhook URL to `https://<domain>/api/webhooks/paystack`.
7. Sign in as admin and complete set-up (ADMIN_GUIDE.md): USD→KES rate, licence rules, commission decision, banners.

## Scheduled jobs

Each job is `GET /api/cron/<name>` with `Authorization: Bearer $CRON_SECRET`. All are idempotent and safe to re-run.

| Job | Suggested schedule | Does |
|---|---|---|
| `notifications` | every 5 minutes | Sends queued emails; retries failures with backoff; marks unsendable ones skipped |
| `reconcile-payments` | every 15 minutes | Asks Paystack about payments left pending (missed webhooks) |
| `expire-orders` | every 15 minutes | Cancels unpaid orders past the payment window and releases stock |
| `expire-holds` | every 5 minutes | Releases unpaid booking holds |
| `subscriptions` | hourly | Renewal reminders, grace, suspension; charges saved cards for renewals |
| `build-payouts` | daily 06:00 EAT | On the settlement day (`payouts.weekday`, weekly by default) groups earnings past their hold, net of recoveries, into payouts for approval; other days it does nothing |
| `quotes` | daily 02:00 EAT | Expires stale quote requests and quotes; purges clinical data past retention |
| `licences` | daily 03:00 EAT | Licence expiry reminders; expires lapsed licences and hides regulated services |
| `fx-refresh` | hourly | Fetches exchange rates from the configured provider (does nothing when `fx.provider` is manual) |
| `reschedules` | every 15 minutes | Lapses reschedule requests nobody answered in time |
| `vendor-documents` | daily 04:00 EAT | Reminds vendors 30 and 7 days before a document expires; flags expired ones for review |

On Vercel, add these to `vercel.json` `crons` (Vercel cron sends `Authorization: Bearer $CRON_SECRET` automatically
when `CRON_SECRET` is set). Hobby plans limit cron frequency; use an external scheduler if needed.

## Paystack configuration checklist

Do these in the Paystack dashboard, in test mode first. Nothing here is switched on by deploying.

1. **Keys:** put `sk_test_…` in `PAYSTACK_SECRET_KEY`. Live keys are refused until `PAYMENTS_LIVE_APPROVED=1`.
2. **Webhook:** URL `https://<site>/api/webhooks/paystack`. Events handled: `charge.success`, `charge.failed`,
   `refund.processed`, `refund.failed`, `transfer.success`, `transfer.failed`, `transfer.reversed`,
   `charge.dispute.create`, `charge.dispute.remind`, `charge.dispute.resolve`. Subscription renewals are charged by
   BMTech's own job against the saved card, so Paystack subscription plans aren't used.
3. **Split payments (optional):** ask Paystack to enable split for the account. Create a subaccount per vendor and
   enter its `ACCT_…` code on the vendor's admin page (Payouts box). Then a Super Admin turns on `payments.split_enabled`.
4. **Controlled settlement:** get written confirmation from Paystack and Kenyan legal advisers that BMTech may collect
   and later pay out. Only then a Super Admin turns on `payments.controlled_settlement_approved`.
5. **Transfers:** enable transfers, verify the business, and add the OTP setting Paystack requires. Only then a Super
   Admin turns on `payouts.live_enabled`. Until then, approving a payout records it and finance pays manually,
   recording the reference.
6. **Test run:** an order, a booking, a subscription, a partial refund and a dispute in test mode, checking the ledger
   on the Finance page after each.

## Static review copy

`npm run preview:static` builds a static design-review copy (`preview/`) with no server features. It is not a deployment.

## Checks before going live

- `npm run typecheck && npm test && npm run build`, then the e2e suite against staging.
- Paystack test-mode payments for an order, a subscription and a booking, including a webhook and a refund.
- Founder approval for live keys (`PAYMENTS_LIVE_APPROVED=1`), legal review items in SECURITY.md.
