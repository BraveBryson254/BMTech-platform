# API documentation

BMTech has no public JSON API. Pages call **server actions**, and a few **route handlers** serve webhooks, jobs,
files and exports. Every entry point authorises on the server; the permission named below is checked inside
`src/server`, not in the page.

## Route handlers

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /api/webhooks/paystack` | `x-paystack-signature` (HMAC-SHA512 of raw body) | Payment, refund and transfer events. 200 on processed or duplicate, 401 on bad signature, 500 to ask Paystack to retry |
| `GET /api/cron/{job}` | `Authorization: Bearer $CRON_SECRET` | Runs a scheduled job (see DEPLOYMENT.md). Returns `{ ok, ms, result }`; 401, or 404 for an unknown job |
| `GET /api/admin/reports/{monthly\|orders\|payouts\|refunds}?from=YYYY-MM-DD&to=YYYY-MM-DD` | Session + `finance.view` | CSV download (Nairobi dates; default last 90 days). 401 signed out, 403 without permission, 400 bad range |
| `GET /files/{id}` | Session + document access rule | Decrypts and streams a private document. `no-store`. 404 when not allowed (no hint the file exists) |
| `GET /media/img/{id}/{320\|640\|1200}.webp` | Public | Normalised public images (product, store, banner) |
| `GET /logout` | Session | Ends the session |

## Server actions

Each takes `(previousState, FormData)` and returns `{ ok: true, message? }` or `{ ok: false, error, fieldErrors? }`.
Unexpected errors are logged and returned as a generic message; nothing is saved.

**Auth** (`src/app/(auth)/actions.ts`): `loginAction`, `registerAction` (rate-limited), `logoutAction`.

**Account** (`src/app/account/actions.ts`): `updateProfileAction`, `changePasswordAction`, `markNotificationsReadAction`.

**Cart and orders** (`src/app/cart`, `src/app/orders`):
`addToCartAction`, `cartLineAction`, `placeOrderAction` (redirects to Paystack), `retryPaymentAction`,
`cancelOrderAction` (unpaid only), `confirmDeliveryAction` (customer or `orders.manage`), `requestRefundAction`,
`vendorOrderAction` (vendor member: processing, ready, shipped, cancel with reason), `payoutAccountAction` (vendor owner),
`refundDecisionAction` and `payoutDecisionAction` (`finance.manage`), `fxRateAction` (`finance.manage`).

**Quotations** (`src/app/quotes/actions.ts`): `requestQuoteAction` (consent required for health data),
`acceptQuoteAction`, `cancelQuoteGroupAction`, `quoteMessageAction`, `sendQuoteAction` and `declineQuoteAction`
(vendor member of an invited vendor).

**Vendors** (`src/app/vendor/actions.ts`): `applyAction`, `storeAction`, `productAction`, `variantAction`, `stockAction`,
`imageAction`, `imageOpAction`, `productStateAction`, `paySubscriptionAction`, `stopAutoRenewAction`.

**Providers and bookings** (`src/app/provider/actions.ts`): `applyProviderAction`, `renewalAction`, `serviceAction`,
`serviceActiveAction`, `availabilityAction`, `providerBookingMoveAction` (confirm, decline, complete, no-show),
`providerPayoutAccountAction` (owner); customer `bookAction`, `retryBookingAction`, `cancelBookingAction`;
admin `licenceDecisionAction` and `providerDecisionAction` and `licenceRuleAction` (`providers.verify`),
`serviceModerationAction` (`services.moderate`).

**Admin** (`src/app/admin/actions.ts`, `src/app/admin/catalogue/actions.ts`):
`vendorDecisionAction` (`vendors.review`), `productDecisionAction` (`products.moderate`),
`settingsAction` and `planAction` (`settings.manage`), `proposeCommissionAction` (`finance.manage`),
`commissionDecisionAction` (`settings.manage`, not the proposer unless super admin),
`grantRoleAction` and `revokeRoleAction` (`admins.manage`), `bannerAction`, `bannerActiveAction`, `featureAction`,
`unfeatureAction` (`content.manage`), `saveCategoryAction`, `addAttributeAction`, `removeAttributeAction`,
`saveBrandAction`, `toggleBrandAction` (`catalogue.manage`).

## Server modules worth knowing

- `applyResult(reference, result, source)`: the only path to a paid state.
- `post(sql, legs, ref)`: balanced ledger posting; throws if legs don't sum to zero.
- `notify(sql, userIds, message)`: outbox write inside the caller's transaction.
- `getSetting(sql, key)`: typed settings; missing keys fail loudly.
- `rateLimit(key, limit, windowSeconds)`: Postgres-backed fixed window.
