# Implementation progress

## Phase 0: discovery and plan (approved)
All 14 recommended decisions approved ("Proceed with the better options").

## Phase 1: brand and design system (delivered for review)

**Done**
- Next.js 16.5 / React 19.3 / Tailwind 4.3 / GSAP project, strict TypeScript.
- Chromatic Flow tokens, six division themes, fluid type scale, three variable fonts.
- Components: Button/ButtonLink, Badge, Price, Field, AwaitingConfiguration, Breadcrumbs, Container.
- Money core: `PriceSpec` with six pricing models in `bigint` minor units.
- Division registry driving nav, footer, pages and themes.
- Header with responsive CTAs and a native `<dialog>` mobile menu; footer.
- Homepage: hero with founder prism portrait and load sequence, Chromatic Flow division band, founder intro.
- Six themed division landing pages; `/book` and `/quote` placeholders; `/design-system` review page.
- Motion tiers with a no-JS safety net; reduced motion respected.
- Unit and e2e tests; WCAG AA contrast test; static review preview published.

**Fixed during Phase 1:** clipped hero headline; rims overlapping caption; invisible flow line;
hidden CTA blocking the menu button; prerender error on the copyright year; three AA contrast failures.

## Phase 2: content (delivered in part)

**Done**
- Logo selected and integrated (header, footer, mobile menu, favicons, share image, About page).
- Content registry `src/content/company.ts` from the founder's corporate profile.
- `/about`: who we are, vision, mission, values, founder biography, qualifications and training, direction, promise.
- `/contact` plus footer contact: phone and email.
- Homepage founder section: biography opening, credentials, link to the full biography.
- Knowledge Hub tagline and service list; Technology & AI and Forex Academy service lists.
- Click-to-play YouTube video on the Knowledge Hub (nothing loads from YouTube before play).
- Removed the "Dr" title everywhere: the supplied qualifications do not support it. A unit test guards this.

**Structure decision (founder, Phase 2):** combined model. The six divisions stay; the profile's
platform services are added as a platform layer (Marketplace, Professional Services, Healthcare network).
All six divisions now have grouped service lists with licensing notes where the profile gives them.

## Phases 3–8: platform (built and tested)
See CHANGELOG.md for each phase.

| Phase | Scope | Status |
|---|---|---|
| 3 | Catalogue, search, storefront, accounts | Done |
| 4 | Vendors, products, $10 subscription, payments core | Done |
| 5 | Cart, checkout, orders, refunds, payouts, finance | Done |
| 6 | Quotations with protected health data | Done |
| 7 | Providers, licence verification, services, bookings | Done |
| 8 | Admin operations, notifications, analytics, hardening, docs | Done |
| 9 | Master implementation pass (audit F1–F15): CSP, auth, subscriptions, FX, commission, routing, ledger, disputes, weekly payouts, notifications, reviews, rescheduling, verification, customers, support, visual analytics | Done |

Final pass (3 Dec 2026): typecheck, lint and build clean; 129/129 unit and integration tests; 27 e2e pass (5 skipped
by design). Not yet verified against the live Paystack sandbox, Resend, Africa's Talking, WhatsApp, exchange-rate APIs
or Supabase: those need network access and keys.

### Needed from BMTech before launch
- Business registration details for Paystack, and test keys for staging.
- Office address and legal pages (terms, privacy, refund policy).
- Confirmation of regulator names (orthotists/prosthetists, rehabilitation specialists, electricians' licence class).
- Validation of the proposed commission rates, then activation by a Super Admin; exchange-rate provider and margin.
- Paystack approval for split payments and vendor subaccounts; transfers enabled for live payouts.
- SMS sender ID (Africa's Talking) and approved WhatsApp templates.
- Real vendors, products and prices (none are invented).
- Legal review of collect-then-payout (ADR-006, ADR-014) and of clinical data handling.
