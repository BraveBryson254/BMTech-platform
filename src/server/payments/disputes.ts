import "server-only";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { refundShare } from "@/server/commission";
import { adminsWith, notify, providerMembers, vendorMembers } from "@/server/notifications/notify";
import { onProviderEvent } from "./events";
import { post } from "./ledger";
import { money } from "@/lib/format";

/**
 * Disputes and chargebacks. While a dispute is open, the order part or booking is held out of payouts
 * (and an unapproved payout containing it can't be approved). A lost dispute reverses the vendor's or provider's
 * share and the commission like a refund; money already paid out becomes a recovery.
 */
type Target = { intentId: string; orderId: string | null; vendorOrderId: string | null; bookingId: string | null; amountMinor: number; currency: string };

async function targetFor(sql: Sql, reference: string): Promise<Target | null> {
  const pi = await one<{ id: string; purpose: string; purpose_id: string; amount_minor: number; currency: string }>(
    sql, "select id, purpose, purpose_id, amount_minor, currency from commerce.payment_intents where reference = $1 and status = 'succeeded'", [reference]);
  if (!pi || pi.purpose === "subscription") return null;
  if (pi.purpose === "booking") return { intentId: pi.id, orderId: null, vendorOrderId: null, bookingId: pi.purpose_id, amountMinor: Number(pi.amount_minor), currency: pi.currency };
  // A card dispute covers the whole charge; with one vendor we can pin it to that part, otherwise to the order.
  const parts = await sql.query<{ id: string }>("select id from commerce.vendor_orders where order_id = $1", [pi.purpose_id]);
  return { intentId: pi.id, orderId: pi.purpose_id, vendorOrderId: parts.length === 1 ? parts[0].id : null, bookingId: null, amountMinor: Number(pi.amount_minor), currency: pi.currency };
}

async function alert(sql: Sql, id: string, title: string, body: string) {
  await notify(sql, await adminsWith(sql, "finance.manage"), { template: "dispute.alert", title, body, link: `/admin/finance?dispute=${id}`, dedupeKey: `dispute:${id}:${title}` });
}

/** Finance or support records a dispute raised outside the card network (a complaint about money). */
export async function openDispute(input: { vendorOrderId?: string; bookingId?: string; reason: string }): Promise<string> {
  const admin = await requirePermission("finance.manage");
  if (input.reason.trim().length < 10) throw new UserError("Describe the dispute.", { reason: "At least 10 characters." });
  return asService(async (sql) => {
    const t = input.vendorOrderId
      ? await one<{ order_id: string; amount: number; currency: string }>(sql,
        "select vo.order_id, vo.subtotal_minor - vo.discount_minor + vo.delivery_minor amount, o.currency from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id where vo.id = $1 and o.payment_status <> 'unpaid'", [input.vendorOrderId])
      : await one<{ order_id: null; amount: number; currency: string }>(sql,
        "select null order_id, price_minor amount, currency from commerce.bookings where id = $1 and payment_status <> 'unpaid'", [input.bookingId]);
    if (!t) throw new UserError("Only paid orders and bookings can be disputed.");
    if (await one(sql, "select 1 from commerce.disputes where (vendor_order_id = $1 or booking_id = $2) and status in ('open', 'under_review')", [input.vendorOrderId ?? null, input.bookingId ?? null])) {
      throw new UserError("A dispute is already open for this.");
    }
    const d = (await one<{ id: string }>(sql,
      `insert into commerce.disputes (order_id, vendor_order_id, booking_id, source, amount_minor, currency, reason, opened_by)
       values ($1, $2, $3, 'admin', $4, $5, $6, $7) returning id`,
      [t.order_id, input.vendorOrderId ?? null, input.bookingId ?? null, t.amount, t.currency, input.reason.trim(), admin.id]))!;
    await audit(sql, { actorId: admin.id, action: "dispute.open", targetType: "dispute", targetId: d.id, reason: input.reason });
    return d.id;
  });
}

/** Close a dispute. `lost` means the money went back to the customer (chargeback or settlement). */
export async function resolveDispute(id: string, outcome: "won" | "lost" | "closed", note: string): Promise<void> {
  const admin = await requirePermission("finance.manage");
  if (note.trim().length < 5) throw new UserError("Record how it was resolved.", { note: "Required." });
  await asService(async (sql) => {
    const d = await one<{ id: string }>(sql, "select id from commerce.disputes where id = $1 and status in ('open', 'under_review') for update", [id]);
    if (!d) throw new UserError("This dispute is already closed.");
    await settle(sql, id, outcome, note.trim(), admin.id);
    await audit(sql, { actorId: admin.id, action: `dispute.${outcome}`, targetType: "dispute", targetId: id, reason: note });
  });
}

async function settle(sql: Sql, id: string, outcome: "won" | "lost" | "closed", note: string, by: string | null) {
  const d = (await one<{ number: string; vendor_order_id: string | null; booking_id: string | null; order_id: string | null; amount_minor: number; currency: string; source: string }>(
    sql, "update commerce.disputes set status = $2, resolution_note = $3, resolved_by = $4, resolved_at = now() where id = $1 returning number, vendor_order_id, booking_id, order_id, amount_minor, currency, source",
    [id, outcome, note, by]))!;
  // Only a card chargeback moves money by itself; an admin dispute is resolved with a refund if the customer is owed.
  if (outcome !== "lost" || d.source !== "provider") return;
  const amount = Number(d.amount_minor);
  if (d.booking_id) {
    const b = (await one<{ provider_id: string; price_minor: number; commission_minor: number; paid_out: boolean }>(sql,
      `select b.provider_id, b.price_minor, b.commission_minor, (b.payout_id is not null and po.status not in ('failed', 'cancelled')) paid_out
         from commerce.bookings b left join commerce.payouts po on po.id = b.payout_id where b.id = $1`, [d.booking_id]))!;
    const comm = refundShare(Number(b.commission_minor), Number(b.price_minor), amount);
    await post(sql, [
      { account: "provider_payable", amountMinor: amount - comm, providerId: b.provider_id },
      { account: "platform_commission", amountMinor: comm, providerId: b.provider_id },
      { account: "provider_clearing", amountMinor: -amount },
    ], { type: "dispute", id, currency: d.currency, memo: `${d.number} lost`, createdBy: by });
    if (b.paid_out) await sql.query("insert into commerce.recoveries (provider_id, amount_minor, currency, reason, dispute_id) values ($1, $2, $3, $4, $5)", [b.provider_id, amount - comm, d.currency, `Chargeback ${d.number}`, id]);
    await sql.query("update commerce.bookings set payment_status = 'refunded' where id = $1", [d.booking_id]);
    await notify(sql, await providerMembers(sql, b.provider_id), { template: "dispute.lost", title: `Chargeback ${d.number}`, body: `The customer's bank returned ${money(amount, d.currency)}.`, link: "/provider/payouts" });
    return;
  }
  const parts = await sql.query<{ id: string; vendor_id: string; total: number; commission: number; settled: boolean }>(
    `select vo.id, vo.vendor_id, vo.subtotal_minor - vo.discount_minor + vo.delivery_minor total, vo.commission_minor commission,
            (vo.settled_via = 'split' or (vo.payout_id is not null and po.status not in ('failed', 'cancelled'))) settled
       from commerce.vendor_orders vo left join commerce.payouts po on po.id = vo.payout_id
      where ${d.vendor_order_id ? "vo.id = $1" : "vo.order_id = $1"} order by vo.number`, [d.vendor_order_id ?? d.order_id]);
  const whole = parts.reduce((s, p) => s + Number(p.total), 0);
  let left = amount;
  const legs: Parameters<typeof post>[1] = [{ account: "provider_clearing", amountMinor: -amount }];
  for (const [i, p] of parts.entries()) {
    const share = i === parts.length - 1 ? left : Math.floor((amount * Number(p.total)) / whole);
    left -= share;
    const comm = refundShare(Number(p.commission), Number(p.total), share);
    legs.push({ account: "vendor_payable", amountMinor: share - comm, vendorId: p.vendor_id }, { account: "platform_commission", amountMinor: comm, vendorId: p.vendor_id });
    if (p.settled && share - comm > 0) {
      await sql.query("insert into commerce.recoveries (vendor_id, amount_minor, currency, reason, dispute_id) values ($1, $2, $3, $4, $5)", [p.vendor_id, share - comm, d.currency, `Chargeback ${d.number}`, id]);
    }
    await notify(sql, await vendorMembers(sql, p.vendor_id), { template: "dispute.lost", title: `Chargeback ${d.number}`, body: `The customer's bank returned ${money(share, d.currency)} for your part of the order.`, link: "/vendor/payouts" });
  }
  await post(sql, legs, { type: "dispute", id, currency: d.currency, memo: `${d.number} lost`, createdBy: by });
}

// Paystack: charge.dispute.create / .remind / .resolve. The reference is the original charge.
onProviderEvent("charge.dispute.create", async (reference, data) =>
  asService(async (sql) => {
    const providerRef = String(data.id ?? reference);
    if (await one(sql, "select 1 from commerce.disputes where provider_reference = $1", [providerRef])) return "dispute:known";
    const t = await targetFor(sql, reference);
    if (!t) return "noop";
    const amount = Number(data.refund_amount ?? 0) > 0 ? Number(data.refund_amount) : t.amountMinor;
    const d = (await one<{ id: string; number: string }>(sql,
      `insert into commerce.disputes (payment_intent_id, order_id, vendor_order_id, booking_id, source, provider_reference, amount_minor, currency, reason)
       values ($1, $2, $3, $4, 'provider', $5, $6, $7, $8) returning id, number`,
      [t.intentId, t.orderId, t.vendorOrderId, t.bookingId, providerRef, amount, t.currency, String(data.category ?? data.reason ?? "Card dispute")]))!;
    await alert(sql, d.id, `Chargeback ${d.number} opened`, `${money(amount, t.currency)} is disputed. Payouts for it are on hold; respond in the Paystack dashboard before the deadline.`);
    return "dispute:opened";
  }));

onProviderEvent("charge.dispute.remind", async (reference, data) =>
  asService(async (sql) => {
    const d = await one<{ id: string; number: string }>(sql, "select id, number from commerce.disputes where provider_reference = $1 and status in ('open', 'under_review')", [String(data.id ?? reference)]);
    if (!d) return "noop";
    await alert(sql, d.id, `Chargeback ${d.number}: response due`, "Paystack is waiting for evidence. Respond before the deadline or it is lost.");
    return "dispute:reminded";
  }));

onProviderEvent("charge.dispute.resolve", async (reference, data) =>
  asService(async (sql) => {
    const d = await one<{ id: string }>(sql, "select id from commerce.disputes where provider_reference = $1 and status in ('open', 'under_review') for update", [String(data.id ?? reference)]);
    if (!d) return "noop";
    // Paystack resolutions: merchant-accepted or declined mean the customer got the money back.
    const resolution = String(data.resolution ?? data.status ?? "");
    const lost = /accepted|declined|lost/i.test(resolution);
    await settle(sql, d.id, lost ? "lost" : "won", `Paystack: ${resolution || "resolved"}`, null);
    return `dispute:${lost ? "lost" : "won"}`;
  }));
