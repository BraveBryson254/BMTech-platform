# Architectural decision records

Short records. Status is Accepted unless marked.

**ADR-001 Postgres with row-level security as the security boundary.** Every request reads as `bm_user`/`bm_anon` with
`app.user_id` set; private columns are hidden with column grants. Service access (`asService`) is used only after an
explicit permission or ownership check in server code. Why: frontend-only checks are not security.

**ADR-002 Embedded PGlite for development and tests.** Same SQL and migrations as Supabase; no network needed. Production
refuses to start without `DATABASE_URL`.

**ADR-003 Money in integer minor units, one currency per order.** No floats in money paths. Mixed-currency carts are refused.

**ADR-004 Payment truth comes from the provider API, not the browser or webhook body.** Webhooks are signature-checked,
de-duplicated, then re-verified with Paystack. `applyResult` is the only path to "paid", and it checks amount and currency.

**ADR-005 Double-entry ledger.** Each posting sums to zero. GMV (clearing), vendor earnings (`vendor_payable`),
platform income (`platform_commission`, `subscription_revenue`) and fees are separate accounts, so reports never mix them.

**ADR-006 Collect, then pay out (Status: needs legal review).** Customers pay BMTech's Paystack account; vendors are paid by
transfer after delivery + hold period + finance approval. Holding customer funds may need CBK guidance; Paystack split
payments (subaccounts) are the alternative if required. The payout code is isolated in `src/server/orders/payouts.ts`.

**ADR-007 Commission configurable and inactive by default.** Rules exist per vendor, category or default; a rule applies only
when active and approved by a named admin. Today every order carries 0 commission.

**ADR-008 Subscription priced in USD, charged in KES at an admin-set rate.** No automatic FX feed; a missing rate blocks billing
rather than guessing. Paid invoices store the rate used.

**ADR-009 Vendors never self-confirm delivery.** Delivery (which starts the payout clock) is confirmed by the customer or an admin.

**ADR-010 Refunds are whole vendor parts.** Partial-line refunds are out of scope for launch; finance can refund outside the
platform and record it if needed.

## ADR-011: Commission needs two people (superseded in part by ADR-017); notifications are never reported as sent without a provider
- **Context:** The directive says commission is inactive until BMTech approves it, and forbids invented confirmations.
- **Decision:** A commission rule is proposed under `finance.manage` and activated under `settings.manage` by someone
  other than the proposer (a super admin may do both, since the founder may be the only admin at launch). Every step is
  audited. Outbound notifications go through an outbox; a channel with no configured provider is marked `skipped` with
  the reason, so delivery reports stay truthful.
- **Consequences:** Small teams rely on the super-admin exception; adding a second admin removes it in practice.

## ADR-012: Embedded Postgres for development and tests
- **Context:** The build environment has no network database.
- **Decision:** PGlite runs the same migrations and RLS as production Postgres; each test file gets its own in-memory
  database. Production refuses to start without `DATABASE_URL` unless `ALLOW_EMBEDDED_DB=1` (local testing only).
- **Consequences:** One connection means nested transactions deadlock in tests; the code avoids nesting, which also
  saves connections in production. Real concurrency is tested only by constraints, not load.

## ADR-013: Per-request rendering with a nonce-based Content-Security-Policy
- **Context:** Audit F1. A static CSP needs `unsafe-inline` for Next.js scripts, which defeats it.
- **Decision:** `src/proxy.ts` issues a fresh nonce per request and sets `script-src 'nonce-…' 'strict-dynamic'`; pages
  render per request (`cacheComponents` off) so the nonce reaches every script tag.
- **Consequences:** No static HTML caching of pages; data is still cached where safe. Third-party scripts must be
  loaded through nonce-carrying tags.

## ADR-014: Payment routing — platform, controlled or Paystack split, chosen per purchase
- **Context:** Approved hybrid model. Holding customer money for later payout (controlled settlement) may need legal
  approval in Kenya; Paystack split needs subaccounts and Paystack approval.
- **Decision:** `decideRoute` picks: subscriptions → platform; fixed-price orders → split only when
  `payments.split_enabled` is on, no item is custom-made and every vendor has a subaccount; otherwise controlled.
  With live keys, controlled settlement is refused until `payments.controlled_settlement_approved` is on. BMTech's
  account bears Paystack fees in splits so vendor shares stay exact. The route is stored on each payment intent.
- **Consequences:** With test keys everything works end to end; with live keys nothing that holds funds runs until a
  Super Admin records approval. Custom and quotation items always go through controlled settlement and customer acceptance.

## ADR-015: Provider and vendor subscriptions gate listing, never data
- **Context:** Approved $10/month plans with a 7-day grace period; "do not delete vendor accounts or historical data".
- **Decision:** A lapsed subscription hides products and services (`app.vendor_can_sell`, `app.provider_listable`) and
  blocks new sales; it deletes nothing. Future tiers are stored inactive. Providers' requirement is a setting so it can be
  relaxed during a staged launch.
- **Consequences:** Unpaid accounts stay recoverable by paying; reports keep their history.

## ADR-016: Exchange rates are recorded, never recomputed
- **Context:** "Never recalculate a historical transaction using today's exchange rate."
- **Decision:** Rates refresh from a configured provider (or manual entry) with a margin and maximum age; each order,
  payment and payout stores the rate and source it used. Stale rates follow `fx.fallback` (last known or block).
- **Consequences:** Reports in another currency use stored rates; a provider outage can block checkout only when the
  fallback is set to block.

## ADR-017: Only a Super Admin activates commission; rules are dated and stored on each sale
- **Context:** Master prompt 3.4 replaces the two-person rule: proposals may come from finance, activation is a Super
  Admin decision. Rates are proposals until validated.
- **Decision:** Rules have scope (default, category, vendor, quotation, service category, provider) and
  `effective_from`/`effective_to`. Activating a rule closes the previous rule for the same target at the new start.
  The rate and rule id are written onto each order line and booking at sale time.
- **Consequences:** Changing a rate never touches history; reports show which rule produced each amount.

## ADR-018: Support staff get tickets, not money or documents
- **Context:** "A support administrator must not automatically receive Super Admin financial privileges" and must not
  see confidential verification documents.
- **Decision:** A `support` role holds `support.manage` only. Anything needing more is escalated to the team holding
  that permission (orders, finance, verification, customer accounts), who are notified; support keeps the conversation.
  Internal notes are hidden from customers by row-level security, not by filtering in code.
- **Consequences:** Support can't refund or view documents even by URL; escalation adds a step for those cases.
