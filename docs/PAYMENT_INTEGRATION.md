# Payment integration

**Provider: Paystack** (cards and M-Pesa in Kenya), behind `PaymentProvider` (`src/server/payments/provider.ts`) so
another gateway can be added without touching orders, subscriptions or bookings.

**Status:** implemented and tested against a fake provider. **Not yet tested against the Paystack sandbox**: the build
environment can't reach it. Keys aren't configured, so checkout currently stops with "Payments are not configured yet"
(verified in the browser tests). Live keys are blocked until `PAYMENTS_LIVE_APPROVED=1`.

## Flow

1. The server creates a `payment_intent` (purpose `order`, `subscription` or `booking`; amount and currency from the
   database, never from the browser) and calls Paystack `transaction/initialize`. The customer pays on Paystack's page.
2. Paystack calls `/api/webhooks/paystack`. The handler checks the HMAC-SHA512 signature over the raw body, stores the
   event (unique key, so duplicates are ignored), then **re-verifies the transaction with the Paystack API**.
3. `applyResult` is the only code that marks an intent paid. It checks amount and currency, is idempotent, and runs the
   purpose's handler in the same transaction: order → paid and split by vendor; subscription → period extended from the
   paid-up date; booking → pending provider confirmation.
4. The return page (`/payments/return`) also verifies with the API, so the customer sees the real state if the webhook
   is late. It never marks anything paid from query parameters.
5. `reconcile-payments` asks Paystack about intents still pending, to cover missed webhooks.

Late payments (after an order expired or a hold lapsed) re-reserve if possible; otherwise a full refund is opened.

## Ledger

Every money movement posts balanced entries (debits positive, credits negative; each posting sums to zero) to `commerce.ledger_entries`:

| Event | Entries |
|---|---|
| Order paid | provider_clearing +(total − gateway fee); payment_fees +fee; vendor_payable −net per vendor; platform_commission −commission |
| Subscription paid | provider_clearing +(amount − fee); payment_fees +fee; subscription_revenue −amount |
| Booking paid | provider_clearing +(price − fee); payment_fees +fee; provider_payable −(price − commission); platform_commission −commission |
| Refund completed | reverses the share it refunds (refunds_payable for late payments) |
| Payout paid | vendor_payable / provider_payable +amount; payouts −amount |

Reports keep **GMV** (customer payments for orders), **vendor/provider earnings** (owed to them) and **platform income**
(commission + subscriptions) apart.

## Refunds

Customer request (orders) or cancellation (bookings) → finance approval where required → Paystack refund API →
`refund.processed` webhook completes it and reverses the ledger. Bookings cancelled more than 24 hours ahead are
approved automatically. Finance can refund part of an amount (`issueRefund`). Commission is reversed in proportion
(rounded half up). If the seller's share was already paid out (or settled by split), a **recovery** is recorded and
netted from their next payouts.

## Routing (ADR-014)

Each payment intent stores its route: `platform` (subscriptions), `split` (Paystack dynamic split to the vendor's
subaccount; BMTech bears fees) or `controlled` (BMTech collects, pays out later). Split only when
`payments.split_enabled`, no custom items and every vendor has a subaccount. With live keys, controlled is refused until
`payments.controlled_settlement_approved`.

## Disputes

`charge.dispute.create`/`remind`/`resolve` webhooks, or finance recording one by hand, open a dispute that holds the
related payout. A lost dispute reverses the seller and commission shares (chargeback account) and creates recoveries
where shares were already settled.

## Payouts

Settlement is weekly by default (`payouts.frequency`, `payouts.weekday`, Nairobi time); amounts under
`payouts.min_minor` roll over, recoveries are deducted, open disputes and unaccepted custom or quotation items hold.
`build-payouts` groups delivered vendor orders (after `payouts.hold_days_after_delivery`, default 7) and completed
bookings (after `payouts.hold_days_after_service`, default 3) with no open refund, for vendors and providers in good
standing with a payout account. Finance approves each payout. With `payouts.live_enabled` (or test keys) the server creates a Paystack transfer
recipient and transfer (reference = payout id); otherwise approval only records it and finance enters the manual
payment reference. `transfer.success` marks it paid; `transfer.failed`/`reversed` releases the items
for the next run.

## Subscription

Vendor plan: USD 10.00 a month, charged in KES at the admin-set USD→KES rate (refused if no rate). Saved-card renewals
use the card authorisation Paystack returns; card details never reach BMTech. Missed renewal → grace
(`subscriptions.grace_days`, 7) → suspended. Products hide on suspension; nothing is deleted. Providers pay the same
$10/month plan; unpaid providers aren't listed while `subscriptions.providers_required` is on.

## Webhook events handled

`charge.success`, `charge.failed`, `refund.processed`, `refund.failed`, `transfer.success`, `transfer.failed`,
`transfer.reversed`, `charge.dispute.create`, `charge.dispute.remind`, `charge.dispute.resolve`. Others are stored and ignored.
