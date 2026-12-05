import "server-only";
import { audit } from "@/server/audit";
import { assertProviderMember, assertVendorMember } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { convert } from "@/server/fx";
import { notify, providerMembers, vendorMembers } from "@/server/notifications/notify";
import { decideRoute } from "@/server/payments/routing";
import { createIntent, registerPurpose, startCheckout, type Intent } from "@/server/payments/intents";
import { post } from "@/server/payments/ledger";
import { paymentProvider } from "@/server/payments/provider";
import { getSetting } from "@/server/settings";
import { money } from "@/lib/format";

/**
 * One subscription engine for product vendors and professional providers (approved: USD 10/month each,
 * one plan at launch, 7-day grace). Lapsing never deletes anything: listing stops (database entitlement
 * functions app.vendor_can_sell / app.provider_subscribed) and comes back on payment.
 */
export type Subject = { kind: "vendor" | "provider"; id: string };

const col = (s: Subject) => (s.kind === "vendor" ? "vendor_id" : "provider_id");
const home = (s: Subject) => (s.kind === "vendor" ? "/vendor/subscription" : "/provider/subscription");
const members = (sql: Sql, s: Subject) => (s.kind === "vendor" ? vendorMembers(sql, s.id) : providerMembers(sql, s.id));
const subjectOf = (r: { vendor_id: string | null; provider_id: string | null }): Subject =>
  r.vendor_id ? { kind: "vendor", id: r.vendor_id } : { kind: "provider", id: r.provider_id! };

interface Sub {
  id: string; vendor_id: string | null; provider_id: string | null; status: string;
  current_period_end: Date | null; grace_until: Date | null; cancel_at_period_end: boolean;
  renewal_method: "card_auto" | "prompt"; provider_authorization: string | null;
  price_minor: number; plan_currency: string; interval_months: number;
}
const SUB_SELECT = `select s.*, p.price_minor, p.currency plan_currency, p.interval_months
  from commerce.subscriptions s join commerce.subscription_plans p on p.id = s.plan_id`;

const addMonths = (d: Date, n: number) => { const r = new Date(d); r.setUTCMonth(r.getUTCMonth() + n); return r; };
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Charge currency comes from settings (Kenya: KES). */
export const chargeCurrency = (sql: Sql) => getSetting(sql, "currency.checkout");

/** Creates the subscription row a new vendor or provider starts with (awaiting first payment). */
export async function createSubscription(sql: Sql, s: Subject): Promise<void> {
  await sql.query(
    `insert into commerce.subscriptions (${col(s)}, plan_id)
     select $1, id from commerce.subscription_plans where audience = $2 and tier = 'standard' and is_active order by updated_at desc limit 1
     on conflict do nothing`, [s.id, s.kind]);
}

/** The open invoice for the next period. The exchange rate is locked onto the invoice when it's created. */
export async function openInvoice(sql: Sql, sub: Sub, now = new Date()) {
  const running = sub.current_period_end && ["active", "grace_period"].includes(sub.status);
  const start = running ? sub.current_period_end! : now;
  const existing = await one<{ id: string; amount_minor: number; currency: string; number: string }>(sql,
    "select id, amount_minor, currency, number from commerce.subscription_invoices where subscription_id = $1 and status = 'open' order by created_at desc limit 1", [sub.id]);
  if (existing) return existing;
  const currency = await chargeCurrency(sql);
  const c = await convert(sql, sub.price_minor, sub.plan_currency, currency);
  if (!c) throw new UserError(`BMTech hasn't set the ${sub.plan_currency} to ${currency} rate yet, so the subscription can't be billed. Please try again later.`);
  const subject = subjectOf(sub);
  return (await one<{ id: string; amount_minor: number; currency: string; number: string }>(sql,
    `insert into commerce.subscription_invoices (subscription_id, ${col(subject)}, period_start, period_end, reference_amount_minor, reference_currency,
        amount_minor, currency, fx_rate, fx_source, fx_rate_at, due_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $3)
     on conflict (subscription_id, period_start) do update set status = 'open' returning id, amount_minor, currency, number`,
    [sub.id, subject.id, start, addMonths(start, sub.interval_months), sub.price_minor, sub.plan_currency, c.amountMinor, currency, c.rate, c.source, c.at]))!;
}

function assertMember(viewer: Viewer, s: Subject) {
  if (s.kind === "vendor") assertVendorMember(viewer, s.id); else assertProviderMember(viewer, s.id);
}

/** Pay (first time, renewal, or reactivation after suspension or cancellation). Returns the hosted checkout address. */
export async function startSubscriptionPayment(viewer: Viewer, s: Subject, method: "card_auto" | "prompt"): Promise<string> {
  assertMember(viewer, s);
  const intent = await asService(async (sql) => {
    const ok = s.kind === "vendor"
      ? (await one<{ status: string }>(sql, "select status from vendors where id = $1", [s.id]))?.status === "approved"
      : ["verified", "renewal_pending"].includes((await one<{ verification_status: string }>(sql, "select verification_status from providers where id = $1", [s.id]))?.verification_status ?? "");
    if (!ok) throw new UserError(s.kind === "vendor"
      ? "Your vendor account must be approved (and not suspended) before paying."
      : "Your profile must be verified before you can subscribe.");
    const sub = await one<Sub>(sql, `${SUB_SELECT} where s.${col(s)} = $1 for update of s`, [s.id]);
    if (!sub) throw new UserError("No subscription found. Contact BMTech support.");
    const window = await getSetting(sql, "subscriptions.renew_window_days");
    if (sub.status === "active" && sub.current_period_end && sub.current_period_end.getTime() - Date.now() > window * 864e5) {
      throw new UserError(`Your subscription is paid up. You can renew in the last ${window} days of the period.`);
    }
    await sql.query("update commerce.subscriptions set renewal_method = $2, cancel_at_period_end = false where id = $1", [sub.id, method]);
    const invoice = await openInvoice(sql, sub);
    const intent = await createIntent(sql, { purpose: "subscription", purposeId: invoice.id, userId: viewer.id, amountMinor: invoice.amount_minor, currency: invoice.currency, route: await decideRoute(sql, "subscription") });
    await sql.query("update commerce.subscription_invoices set payment_intent_id = $2 where id = $1", [invoice.id, intent.id]);
    return intent;
  });
  return startCheckout(intent, viewer.email);
}

/** Payment confirmed by the provider: extend the period, record revenue, keep a reusable card if chosen. */
async function onPaid(sql: Sql, intent: Intent, result: Parameters<Parameters<typeof registerPurpose>[1]["succeeded"]>[2]) {
  const inv = await one<{ id: string; subscription_id: string; vendor_id: string | null; provider_id: string | null; status: string; number: string }>(
    sql, "select * from commerce.subscription_invoices where id = $1 for update", [intent.purpose_id]);
  if (!inv) throw new Error(`Invoice ${intent.purpose_id} missing`);
  if (inv.status === "paid") return;
  const sub = (await one<Sub>(sql, `${SUB_SELECT} where s.id = $1 for update of s`, [inv.subscription_id]))!;
  // Active or in grace: continue from the paid-up date (grace days are not free). Otherwise a fresh period starts now.
  const continuing = ["active", "grace_period"].includes(sub.status) && sub.current_period_end;
  const start = continuing ? sub.current_period_end! : new Date();
  const end = addMonths(start, sub.interval_months);
  await sql.query("update commerce.subscription_invoices set status = 'paid', paid_at = now(), period_start = $2, period_end = $3 where id = $1", [inv.id, start, end]);
  const keepCard = sub.renewal_method === "card_auto" && result.authorization?.reusable;
  await sql.query(
    `update commerce.subscriptions set status = 'active', current_period_start = $2, current_period_end = $3, grace_until = null,
        cancelled_at = null, cancel_at_period_end = false,
        provider_authorization = case when $4::text is not null then $4 else provider_authorization end,
        renewal_method = case when $5 then renewal_method else 'prompt' end
      where id = $1`,
    [inv.subscription_id, start, end, keepCard ? result.authorization!.code : null, keepCard || sub.renewal_method === "prompt"]);
  const subject = subjectOf(inv);
  const fee = result.feeMinor ?? 0;
  await post(sql, [
    { account: "provider_clearing", amountMinor: intent.amount_minor - fee },
    { account: "payment_fees", amountMinor: fee },
    { account: "subscription_revenue", amountMinor: -intent.amount_minor, vendorId: inv.vendor_id ?? undefined, providerId: inv.provider_id ?? undefined },
  ], { type: "subscription_invoice", id: inv.id, currency: intent.currency, memo: inv.number });
  await audit(sql, { actorId: null, actorKind: "system", action: "subscription.paid", targetType: subject.kind, targetId: subject.id, after: { invoice: inv.number, until: end } });
  await notify(sql, await members(sql, subject), {
    template: "subscription.paid", title: "Subscription payment received", dedupeKey: `subscription.paid:${inv.id}`,
    body: `${money(intent.amount_minor, intent.currency)} received for invoice ${inv.number}. Your ${subject.kind === "vendor" ? "store" : "profile"} is active until ${day(end)}.`,
    link: home(subject),
  });
}

registerPurpose("subscription", {
  succeeded: onPaid,
  async failed(sql, intent, reason) {
    const inv = await one<{ vendor_id: string | null; provider_id: string | null; number: string }>(sql, "select vendor_id, provider_id, number from commerce.subscription_invoices where id = $1", [intent.purpose_id]);
    if (!inv) return;
    const s = subjectOf(inv);
    await notify(sql, await members(sql, s), {
      template: "subscription.payment_failed", title: "Subscription payment didn't go through",
      body: `Payment for invoice ${inv.number} failed (${reason.replace(/_/g, " ")}). You can try again from your dashboard.`, link: home(s),
    });
  },
});

/**
 * Daily billing cycle for both audiences: reminders, saved-card renewals, grace, suspension, scheduled cancellations.
 * Never deletes data.
 */
export async function runSubscriptionCycle(now = new Date()) {
  const summary = { reminded: 0, autoCharged: 0, toGrace: 0, suspended: 0, cancelled: 0 };
  const { graceDays, reminderDays } = await asService(async (sql) => ({
    graceDays: await getSetting(sql, "subscriptions.grace_days"),
    reminderDays: await getSetting(sql, "subscriptions.reminder_days"),
  }));
  const label = (s: Subject) => (s.kind === "vendor" ? "products" : "services");

  // 1. Reminders before the period ends (not for subscriptions set to cancel).
  const upcoming = await asService((sql) => sql.query<Sub>(
    `${SUB_SELECT} where s.status = 'active' and not s.cancel_at_period_end and s.current_period_end between $1 and $1 + make_interval(days => $2)
       and not exists (select 1 from commerce.subscription_invoices i where i.subscription_id = s.id and i.period_start = s.current_period_end and i.reminder_sent_at is not null)`,
    [now, reminderDays]));
  for (const sub of upcoming) {
    await asService(async (sql) => {
      const s = subjectOf(sub);
      const inv = await openInvoice(sql, sub, now).catch((err) => (err instanceof UserError ? null : Promise.reject(err)));
      const auto = sub.renewal_method === "card_auto" && sub.provider_authorization;
      if (inv) await sql.query("update commerce.subscription_invoices set reminder_sent_at = now() where id = $1", [inv.id]);
      await notify(sql, await members(sql, s), {
        template: "subscription.reminder", dedupeKey: `subscription.reminder:${sub.id}:${day(sub.current_period_end!)}`,
        title: auto ? "Your subscription renews soon" : "Your subscription is due soon",
        body: auto
          ? `Your saved card will be charged ${inv ? money(inv.amount_minor, inv.currency) : ""} on ${day(sub.current_period_end!)}.`
          : `Pay ${inv ? money(inv.amount_minor, inv.currency) + " " : ""}before ${day(sub.current_period_end!)} to keep your ${label(s)} visible.`,
        link: home(s),
      });
      summary.reminded++;
    });
  }

  // 2. Cancellations scheduled for the period end take effect (no grace: the person chose to stop).
  const ending = await asService((sql) => sql.query<{ id: string; vendor_id: string | null; provider_id: string | null }>(
    "update commerce.subscriptions set status = 'cancelled', cancelled_at = now() where status = 'active' and cancel_at_period_end and current_period_end <= $1 returning id, vendor_id, provider_id", [now]));
  for (const r of ending) {
    await asService(async (sql) => {
      const s = subjectOf(r);
      await notify(sql, await members(sql, s), { template: "subscription.cancelled", title: "Subscription ended", link: home(s),
        body: `As you asked, your subscription has ended and your ${label(s)} are hidden. Orders, bookings and earnings stay available. Pay any time to come back.` });
    });
    summary.cancelled++;
  }

  // 3. Period ended unpaid: grace period opens; try a saved card.
  const due = await asService((sql) => sql.query<Sub & { email: string | null }>(
    `${SUB_SELECT.replace("select s.*,", "select s.*, coalesce(v.email, pr.email)::text email,").replace("from commerce.subscriptions s", "from commerce.subscriptions s left join vendors v on v.id = s.vendor_id left join providers pr on pr.id = s.provider_id")}
      where s.status = 'active' and s.current_period_end <= $1`, [now]));
  for (const sub of due) {
    const s = subjectOf(sub);
    const intent = await asService(async (sql) => {
      const graceUntil = new Date(sub.current_period_end!.getTime() + graceDays * 864e5);
      await sql.query("update commerce.subscriptions set status = 'grace_period', grace_until = $2 where id = $1 and status = 'active'", [sub.id, graceUntil]);
      summary.toGrace++;
      await notify(sql, await members(sql, s), {
        template: "subscription.grace", title: "Subscription renewal failed", dedupeKey: `subscription.grace:${sub.id}:${day(sub.current_period_end!)}`,
        body: `Your ${label(s)} stay visible until ${day(graceUntil)}. Pay before then to avoid suspension. Existing orders, bookings and earnings are not affected, and nothing is deleted.`,
        link: home(s),
      });
      if (sub.renewal_method !== "card_auto" || !sub.provider_authorization) return null;
      const inv = await openInvoice(sql, { ...sub, status: "grace_period" }, now).catch((err) => (err instanceof UserError ? null : Promise.reject(err)));
      if (!inv) return null;
      const owner = await one<{ user_id: string }>(sql,
        `select user_id from ${s.kind === "vendor" ? "vendor_members where vendor_id" : "provider_members where provider_id"} = $1 and role = 'owner' limit 1`, [s.id]);
      const intent = await createIntent(sql, { purpose: "subscription", purposeId: inv.id, userId: owner!.user_id, amountMinor: inv.amount_minor, currency: inv.currency, route: await decideRoute(sql, "subscription") });
      await sql.query("update commerce.subscription_invoices set payment_intent_id = $2 where id = $1", [inv.id, intent.id]);
      await sql.query("update commerce.payment_intents set status = 'pending' where id = $1", [intent.id]);
      return intent;
    });
    if (intent && sub.email) {
      // The result is applied by the webhook (or reconciliation); here we only start the charge.
      await paymentProvider()
        .chargeAuthorization({ reference: intent.reference, authorizationCode: sub.provider_authorization!, email: sub.email, amountMinor: intent.amount_minor, currency: intent.currency })
        .then(() => summary.autoCharged++)
        .catch((err) => console.error("auto-renew charge", s.kind, s.id, err));
    }
  }

  // 4. A reminder midway through grace.
  const mid = await asService((sql) => sql.query<Sub>(
    `${SUB_SELECT} where s.status = 'grace_period' and s.grace_until > $1 and s.grace_until <= $1 + interval '3 days'`, [now]));
  for (const sub of mid) {
    await asService(async (sql) => {
      const s = subjectOf(sub);
      await notify(sql, await members(sql, s), {
        template: "subscription.grace_reminder", title: "Subscription still unpaid", dedupeKey: `subscription.grace_reminder:${sub.id}:${day(sub.grace_until!)}`,
        body: `Your ${label(s)} will be hidden on ${day(sub.grace_until!)} unless the subscription is paid.`, link: home(s),
      });
    });
  }

  // 5. Grace over: suspended (listing already stopped at grace_until through the entitlement check).
  const expired = await asService((sql) => sql.query<{ id: string; vendor_id: string | null; provider_id: string | null }>(
    "update commerce.subscriptions set status = 'suspended' where status = 'grace_period' and grace_until <= $1 returning id, vendor_id, provider_id", [now]));
  for (const r of expired) {
    await asService(async (sql) => {
      const s = subjectOf(r);
      await audit(sql, { actorId: null, actorKind: "system", action: "subscription.suspended", targetType: s.kind, targetId: s.id, reason: "Grace period ended unpaid" });
      await notify(sql, await members(sql, s), {
        template: "subscription.suspended", title: `${s.kind === "vendor" ? "Store" : "Profile"} paused: subscription unpaid`, link: home(s),
        body: `Your ${label(s)} are hidden from customers. Existing orders and bookings continue and your earnings stay available. Pay the subscription to restore your listing; nothing has been deleted.`,
      });
      await notify(sql, await adminsWithFinance(sql), { template: "admin.subscription_suspended", title: `${s.kind === "vendor" ? "Vendor" : "Provider"} subscription suspended`, body: "Grace period ended unpaid.", link: "/admin/subscriptions" });
    });
    summary.suspended++;
  }
  return summary;
}

async function adminsWithFinance(sql: Sql) {
  const { adminsWith } = await import("@/server/notifications/notify");
  return adminsWith(sql, "finance.view");
}

export async function stopAutoRenew(viewer: Viewer, s: Subject) {
  assertMember(viewer, s);
  await asService(async (sql) => {
    await sql.query(`update commerce.subscriptions set renewal_method = 'prompt', provider_authorization = null where ${col(s)} = $1`, [s.id]);
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "subscription.auto_renew_off", targetType: s.kind, targetId: s.id });
  });
}

/** Cancel at the end of the paid period (or straight away if nothing is paid). Undo by paying again. */
export async function cancelSubscription(viewer: Viewer, s: Subject, reason: string) {
  assertMember(viewer, s);
  await asService(async (sql) => {
    const sub = await one<Sub>(sql, `${SUB_SELECT} where s.${col(s)} = $1 for update of s`, [s.id]);
    if (!sub || ["cancelled", "suspended", "pending_payment"].includes(sub.status)) throw new UserError("There's no running subscription to cancel.");
    if (sub.status === "active") {
      await sql.query("update commerce.subscriptions set cancel_at_period_end = true, renewal_method = 'prompt', provider_authorization = null where id = $1", [sub.id]);
    } else {
      await sql.query("update commerce.subscriptions set status = 'cancelled', cancelled_at = now(), provider_authorization = null where id = $1", [sub.id]);
    }
    await sql.query("update commerce.subscription_invoices set status = 'void' where subscription_id = $1 and status = 'open'", [sub.id]);
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "subscription.cancel", targetType: s.kind, targetId: s.id, reason: reason.slice(0, 500) || null });
  });
}

/** Undo a scheduled cancellation while the period is still running. */
export async function resumeSubscription(viewer: Viewer, s: Subject) {
  assertMember(viewer, s);
  await asService(async (sql) => {
    const r = await sql.query(`update commerce.subscriptions set cancel_at_period_end = false where ${col(s)} = $1 and status = 'active' and cancel_at_period_end returning id`, [s.id]);
    if (!r.length) throw new UserError("Nothing to resume.");
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "subscription.resume", targetType: s.kind, targetId: s.id });
  });
}

/** What the subscription page shows: plan, quote at today's rate, status, invoices and history. */
export async function subscriptionView(s: Subject) {
  return asService(async (sql) => {
    const sub = await one<Sub & { name: string; cancelled_at: Date | null; exempt: boolean }>(sql,
      `${SUB_SELECT.replace("select s.*,", "select s.*, p.name,")} where s.${col(s)} = $1`, [s.id]);
    const exempt = (await one<{ e: boolean }>(sql, `select subscription_exempt e from ${s.kind === "vendor" ? "vendors" : "providers"} where id = $1`, [s.id]))?.e ?? false;
    const currency = await chargeCurrency(sql);
    return {
      sub, exempt, currency,
      required: s.kind === "vendor" || (await getSetting(sql, "subscriptions.providers_required")),
      renewWindowDays: await getSetting(sql, "subscriptions.renew_window_days"),
      quote: sub ? await convert(sql, sub.price_minor, sub.plan_currency, currency) : null,
      invoices: await sql.query<{ number: string; period_start: Date; period_end: Date; amount_minor: number; currency: string; reference_amount_minor: number; reference_currency: string; fx_rate: string | null; status: string; paid_at: Date | null }>(
        `select number, period_start, period_end, amount_minor, currency, reference_amount_minor, reference_currency, fx_rate, status, paid_at
           from commerce.subscription_invoices where ${col(s)} = $1 order by created_at desc limit 24`, [s.id]),
      history: sub ? await sql.query<{ from_status: string | null; to_status: string; created_at: Date }>(
        "select from_status, to_status, created_at from commerce.subscription_events where subscription_id = $1 order by id desc limit 20", [sub.id]) : [],
    };
  });
}
