# Known limitations

- **Logo is a raster** cropped from the supplied artwork; it suits dark surfaces only. A vector master is needed.
- **Services are names only**: no prices, durations or scope yet (catalogue phase). Marketplace and
  professional-services listings aren't live; their join buttons go to the Contact page.
- **Desktop header lists the six divisions only**; the platform pages are reached from the homepage, footer and mobile menu.
- **Office address and legal pages** are not supplied. Phone and WhatsApp (+254 101 509 728) and Instagram, TikTok and YouTube links are live.
- **The YouTube video has no title** on the site because none was supplied; it doesn't play inside the claude.ai preview (third-party frames are blocked there), but the "Watch on YouTube" link works.
- **WebGL chromatic displacement and Lenis are not built** (Phase 6 / feature flag).
- **Portrait resolution** is limited by the supplied photos (largest variant 900px wide); sharper originals would help.
- **Healthcare and Knowledge pages keep the dark header and footer**, so the light theme applies to page content only (by design, open to review).
- **Deferred components**: Select, DatePicker, Dialog, Tabs, Toast.
- **Copyright year is fixed at build time**; each deploy refreshes it.
- **Static preview** turns off `cacheComponents`, uses plain page loads instead of client navigation,
  and isn't a production build.
- The ChatGPT design-discussion link couldn't be read; nothing from it is reflected beyond what the spec contains.

## Marketplace (Phases 3–5)
- **Paystack is untested against the live sandbox.** The sandbox isn't reachable from the build environment; payments are tested
  with a fake provider that uses the real signature check. Kenyan transfer recipient types (M-Pesa `mobile_money`, bank codes)
  must be confirmed in the Paystack sandbox before payouts go live.
- **Collect-then-payout needs legal confirmation** (see ADR-006).
- **Refunds** can be partial. A refund after payout creates a recovery netted from the vendor's next payouts; if the
  vendor never earns again, BMTech must recover it outside the platform.
- **Payment fees are absorbed by BMTech** on refunds (Paystack doesn't return them).
- **Uploaded files are written before the database transaction commits**, so a failed save can leave an unreferenced blob.
  A cleanup job is planned.
- **The public image route serves any stored public image id**, including images later removed from a listing.
- **Concurrency is enforced by conditional SQL updates.** Tests run on one connection, so real concurrent load is untested.
- **No catalogue products exist.** Nothing is hardcoded; the shop shows an empty state until vendors list products.

## Providers and bookings (Phases 6–7)
- **Licence rules are research-seeded and unconfirmed.** Regulator names must be confirmed by BMTech in Admin → Provider verification
  before any licence in that profession can be verified.
- **Licence checks are manual.** No Kenyan regulator offers an API the platform can call; the admin records the source and evidence.
- **No service basket.** Each booking is a separate payment. The schema has basket tables for a later release.
- **Rescheduling** moves a booking only within the same service and provider; a change of service means cancel and rebook.
- **Product reviews have no screens yet.** The rules are built and tested on the server (`reviewOrderItem`: delivered lines only, one per line), but there is no customer form or product-page display. Provider and service reviews are complete.
- **Quote measurements are visible to the chosen vendors only.** Admins can't read them, which also means support can't help with them.

## Admin and operations (Phase 8)
- **Email is untested against Resend** (no network from the build environment). Without keys, emails are marked skipped.
- **SMS and WhatsApp adapters are untested against the live services.** Without keys, those messages are recorded as
  skipped. WhatsApp business-initiated messages need templates approved by Meta.
- **Embedded database noise**: running `next start` on PGlite (local testing only) logs Next.js "Date.now() while
  prerendering" errors from inside the database engine. Production uses Postgres and isn't affected.
- **Analytics cover payments and the ledger only** (no traffic analytics; consent-gated web analytics are still a
  pending decision). "New accounts" counts every sign-up, including vendors and providers.
- **Support tickets have no file attachments** and no email-reply parsing; customers reply on the site.

## Waiting on BMTech (switched off until decided)
- **Commission rates** (10% products, mobility, equipment, repairs and quotations; 12% rehabilitation and home healthcare)
  are seeded as inactive proposals. A Super Admin activates each after validation. "Rehabilitation", "home healthcare"
  and "repairs" were mapped to the closest seeded service categories; check the mapping in Settings.
- **Controlled settlement** (holding funds for later payout) is refused with live keys until legal and Paystack
  confirmation is recorded (`payments.controlled_settlement_approved`).
- **Paystack split** needs Paystack approval and a subaccount code per vendor.
- **Live payouts** stay manual until transfers are approved (`payouts.live_enabled`).
- **Regulators** for orthotists/prosthetists and rehabilitation specialists remain "To be confirmed by admin". KHPOA is
  noted only as a research lead; it is not treated as the regulator.
- **Exchange-rate provider** is manual until a provider and margin are chosen.
