# BMTech platform: project overview

BMTech is the founder-led enterprise of Bryson Brave Nyungu (Founder & CEO), spanning six divisions:
Healthcare & Orthopaedics, Mobility (orthotics and prosthetics), Software Engineering & AI,
Electrical Services & Device Repairs, Forex Trading Education, and the Knowledge Hub.

The platform is one website and business system: division sites, bookings, quotations,
a mobility showroom, a priced catalogue, M-Pesa and card payments, and an admin dashboard.

**Authoritative spec:** `BMTech_Project_Handoff_and_Master_Architecture.docx`.
**Approved plan:** Phase 0 plan document (14 decisions, all approved).

## Phases

| Phase | Scope | Status |
|---|---|---|
| 0 | Discovery and architecture plan | Approved |
| 1 | Brand, design system, homepage hero, division shells | Delivered |
| 2 | Logo, founder biography, About, Contact, division content, platform layer | Delivered |
| 3 | Catalogue database, auth, minimal admin, pricing engine | Not started |
| 4 | Bookings and quotations | Not started |
| 5 | Payments (M-Pesa sandbox, card gateway) | Not started |
| 6 | Mobility showroom, WebGL chromatic effects | Not started |
| 7 | Full admin dashboard, analytics, hardening, launch | Not started |

## Working rules carried from the spec

- Never fabricate credentials, prices, testimonials, addresses, URLs, products or video links.
  Missing content renders an `AwaitingConfiguration` state.
- The founder's real photographs only; no altered or synthesised face.
- No hardcoded prices. Money is integer minor units (`bigint`) and is shown only through `<Price>`.
- Clinical data lives in its own schema; payment secrets never reach the browser; payments stay in sandbox until approved.
- A feature is reported as working only after it is tested.

## Commands

```bash
npm run dev             # local development
npm run build           # production build
npm run typecheck && npm run lint
npm test                # unit tests (Vitest)
npm run e2e             # browser tests (Playwright, needs a build)
npm run preview:static  # static review copy in preview/
```
