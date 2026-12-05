# Admin guide

Sign in and open **Admin** from the account menu. The **Overview** lists what needs you, filtered to your role.

## First-time set-up (in this order)

1. **Settings → Exchange rates**: choose manual or an automatic provider, a margin and the maximum age. With manual,
   set USD→KES in Finance. Until a rate exists, subscriptions can't be charged (the site says so; nothing is guessed).
2. **Provider verification → Licence rules (Kenya)**: confirm each profession against the regulator's own source.
   The seeded rules came from research; regulator names for orthotists and prosthetists, and for rehabilitation
   specialists, are blank ("To be confirmed"). Nothing in a profession can be verified until its rule is confirmed.
3. **Settings → Commission**: the proposed rates are listed as inactive proposals. After validating them, a Super
   Admin presses **Activate**. To start a rate on a later date, propose it with **Starts on** set, then activate it. Finance can propose changes; only a Super Admin activates.
4. **Settings → Notifications**: each channel shows whether its server keys are present (email: `RESEND_API_KEY`,
   `EMAIL_FROM`; SMS: `AT_USERNAME`, `AT_API_KEY`; WhatsApp: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`).
5. **Payments**: follow the Paystack checklist in DEPLOYMENT.md before a Super Admin turns on split, controlled
   settlement or live payouts.
6. **Admin team**: give colleagues roles. Use **Support** for people who answer customers: they get the support desk
   only, no money or documents. They must register an account first. See SECURITY.md for the role matrix.
7. **Banners & featured**: add homepage banners and feature live products, stores, providers or services.

## Daily work

| Queue | Where | What to check |
|---|---|---|
| Vendor applications | Vendors | Documents (open each; they're private), trading details. Approve, ask for changes, or decline with a reason |
| Products | Product approvals | Accurate description, correct category and attributes, no medical claims the vendor can't support |
| Providers and licences | Provider verification | Check the licence number with the regulator (register search, phone or email). Record **where you checked** and **what you found**; attach a screenshot if you have one. Then verify the provider |
| Services | Service approvals | The description matches the profession; price and duration are clear |
| Refunds | Finance | Approve or decline (with a reason the customer sees), then send |
| Payouts | Finance | Built on the settlement day (Monday by default) for earnings past their hold, net of recoveries; totals under the minimum roll over. Custom and quotation items wait for customer acceptance. With live transfers off, approve, pay by bank or M-Pesa, then **Record payment** with the reference |
| Disputes | Finance | Opened by Paystack webhooks or by you. Open disputes hold the related payout. Resolve as won, lost or closed; lost reverses the shares |
| Support desk | Support desk | Urgent and high first. Reply, add internal notes, assign, set priority. Escalate refunds, verification or account issues to the right team. Resolving needs a written resolution the customer sees |
| Customers | Customers | Search by name, email, phone or an order, booking or ticket number. Suspending signs the person out and blocks sign-in; history is kept. Always give a reason |
| Reviews | Reviews | Reviews with three reports are hidden automatically. Publish (dismisses reports), hide or remove with a reason |
| Vendor documents | Vendors | Vendors flagged "documents expired" need a new upload; the account isn't suspended automatically |

Licences: the daily `licences` job sends reminders before expiry. On expiry the provider's regulated services disappear
from search and booking until a renewed licence is verified. Nothing is deleted.

## Money screens

- **Finance**: this month's GMV, vendor and provider earnings, platform income (commission + subscriptions), amounts
  owed, and the refund and payout queues.
- **Analytics**: pick a preset (7, 30 or 90 days, 12 months, this year) or your own dates. Money, products and
  services sections with charts; hover a chart or use the arrow keys for values, or open "Show as table". CSV downloads
  and the 12-month summary are at the bottom. Every figure comes from recorded payments and the ledger.

## Settings you can change

Grace days, reminder and renewal windows, payment window, booking hold, payout holding periods, settlement day and
minimum, exchange-rate provider, margin and age, notification channels and hourly cap, review moderation and window,
reschedule notice, limit and answer time, the vendor and provider plan prices, and (Super Admin only) payment routing
and live transfers. Each change is audited. A plan price
change applies from the next charge.

## Audit log

Every decision, setting change, role change, payout and refund is in **Audit log**, with who did it and when.
