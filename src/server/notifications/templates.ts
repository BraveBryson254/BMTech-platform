/**
 * Notification categories. Every template code ("order.paid", "booking.new"…) belongs to one, by prefix.
 * Preferences and unsubscribe work per category; `required` categories always email (security and money owed to you).
 */
export const CATEGORIES = {
  security: { label: "Sign-in and security", hint: "Password resets, email verification and role changes.", required: true },
  orders: { label: "Orders and refunds", hint: "Payment, dispatch, delivery and refund updates.", required: false },
  bookings: { label: "Bookings", hint: "Confirmations, reschedules, cancellations and reminders.", required: false },
  quotes: { label: "Quotations", hint: "New quotes, messages and decisions.", required: false },
  business: { label: "Selling and services", hint: "Applications, verification, listings, licences and subscriptions.", required: false },
  payouts: { label: "Payouts", hint: "Settlements and payout status.", required: true },
  reviews: { label: "Reviews", hint: "New reviews and moderation decisions.", required: false },
  support: { label: "Support", hint: "Replies to your support requests.", required: false },
  admin: { label: "Admin alerts", hint: "Queues and exceptions for BMTech staff.", required: false },
} as const;
export type Category = keyof typeof CATEGORIES;
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[];

const PREFIX: Record<string, Category> = {
  auth: "security", account: "security", admin: "admin",
  order: "orders", vendor_order: "orders", refund: "orders", dispute: "orders",
  booking: "bookings", reschedule: "bookings",
  quote: "quotes",
  vendor: "business", provider: "business", product: "business", service: "business", licence: "business",
  subscription: "business", document: "business",
  payout: "payouts", payouts: "payouts", payout_account: "payouts",
  review: "reviews", ticket: "support", support: "support",
};

export function categoryOf(template: string): Category {
  const prefix = template.split(".")[0];
  // Staff-facing templates are addressed "admin.*"; "account.welcome" stays with security.
  return PREFIX[prefix] ?? "admin";
}

export const isCategory = (v: string): v is Category => v in CATEGORIES;
