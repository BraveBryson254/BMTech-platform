import "server-only";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { adminsWith, notify, vendorMembers } from "@/server/notifications/notify";
import { onProviderEvent } from "@/server/payments/events";
import { post } from "@/server/payments/ledger";
import { paymentProvider } from "@/server/payments/provider";
import { money } from "@/lib/format";
import { refundShare } from "@/server/commission";

const OPEN = ["requested", "approved", "processing", "completed"];

/** Statuses that hold part of the paid amount: an open or completed refund. */
const CLAIMED = ["requested", "approved", "processing", "completed"];

/**
 * Open a refund for one vendor's part of a paid order: the remaining amount by default, or part of it.
 * Allowed after payout or split settlement too: the vendor's share then becomes a recovery from their next payout.
 */
export async function openRefund(sql: Sql, vendorOrderId: string, reason: string, requestedBy: string, status: "requested" | "approved", amountMinor?: number): Promise<string> {
  const vo = await one<{ order_id: string; total: number; currency: string; payment_status: string; intent_id: string | null; claimed: number; open: boolean }>(
    sql,
    `select vo.order_id, vo.subtotal_minor - vo.discount_minor + vo.delivery_minor total, o.currency, o.payment_status,
            (select id from commerce.payment_intents where purpose = 'order' and purpose_id = o.id and status = 'succeeded' limit 1) intent_id,
            coalesce((select sum(amount_minor) from commerce.refunds r where r.vendor_order_id = vo.id and r.status = any($2::text[])), 0)::bigint claimed,
            exists (select 1 from commerce.refunds r where r.vendor_order_id = vo.id and r.status = any($3::text[])) open
       from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id where vo.id = $1 for update of vo`,
    [vendorOrderId, CLAIMED, OPEN.filter((s) => s !== "completed")],
  );
  if (!vo || !vo.intent_id || vo.payment_status === "unpaid") throw new UserError("Only paid orders can be refunded.");
  if (vo.open) throw new UserError("A refund for this part of the order is already open.");
  const left = Number(vo.total) - Number(vo.claimed);
  if (left <= 0) throw new UserError("This part of the order has already been refunded in full.");
  const amount = amountMinor ?? left;
  if (!Number.isInteger(amount) || amount <= 0 || amount > left) throw new UserError(`Refund up to ${money(left, vo.currency)}.`, { amount: "Too much or not a valid amount." });
  const r = (await one<{ id: string }>(
    sql,
    `insert into commerce.refunds (payment_intent_id, order_id, vendor_order_id, amount_minor, currency, reason, status, requested_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [vo.intent_id, vo.order_id, vendorOrderId, amount, vo.currency, reason, status, requestedBy],
  ))!;
  await notify(sql, await adminsWith(sql, "finance.manage"), {
    template: "refund.review", title: `Refund ${status === "approved" ? "to send" : "requested"}: ${money(amount, vo.currency)}`, body: reason, link: `/admin/finance?refund=${r.id}`,
  });
  return r.id;
}

/** Finance refunds part or all of an order part or booking directly (e.g. after a support case), and sends it. */
export async function issueRefund(target: { vendorOrderId?: string; bookingId?: string }, amountMinor: number, reason: string): Promise<string> {
  const admin = await requirePermission("finance.manage");
  if (reason.trim().length < 5) throw new UserError("Give a reason.", { reason: "Required." });
  const id = await asService(async (sql) => {
    const id = target.vendorOrderId
      ? await openRefund(sql, target.vendorOrderId, reason.trim(), admin.id, "approved", amountMinor)
      : await openBookingRefund(sql, target.bookingId!, reason.trim(), admin.id, "approved", amountMinor);
    await sql.query("update commerce.refunds set reviewed_by = $2 where id = $1", [id, admin.id]);
    await audit(sql, { actorId: admin.id, action: "refund.issue", targetType: "refund", targetId: id, after: { amount: amountMinor }, reason });
    return id;
  });
  await sendRefund(id);
  return id;
}

export async function requestRefund(viewer: Viewer, vendorOrderId: string, reason: string): Promise<void> {
  if (reason.trim().length < 10) throw new UserError("Tell us what went wrong (at least a sentence).", { reason: "At least 10 characters." });
  await asService(async (sql) => {
    const vo = await one<{ vendor_id: string; number: string; fulfilment_status: string }>(
      sql, "select vo.vendor_id, vo.number, vo.fulfilment_status from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id where vo.id = $1 and o.customer_id = $2 for update of vo", [vendorOrderId, viewer.id]);
    if (!vo) throw new UserError("Order not found.");
    if (vo.fulfilment_status === "cancelled" || vo.fulfilment_status === "awaiting_payment") throw new UserError("Nothing to refund for this part of the order.");
    await openRefund(sql, vendorOrderId, reason.trim(), viewer.id, "requested");
    await notify(sql, await vendorMembers(sql, vo.vendor_id), { template: "refund.requested", title: `Refund requested on ${vo.number}`, body: reason.trim(), link: `/vendor/orders/${vendorOrderId}` });
  });
}

/** Finance decides on a requested refund; approved ones are sent to the provider straight away. */
export async function reviewRefund(refundId: string, decision: "approve" | "reject", note: string | null): Promise<void> {
  const admin = await requirePermission("finance.manage");
  if (decision === "reject" && !note?.trim()) throw new UserError("Give the customer a reason.", { note: "Required to reject." });
  await asService(async (sql) => {
    const r = await one<{ requested_by: string }>(
      sql, "update commerce.refunds set status = $2, reviewed_by = $3, review_note = $4 where id = $1 and status = 'requested' returning requested_by",
      [refundId, decision === "approve" ? "approved" : "rejected", admin.id, note]);
    if (!r) throw new UserError("This refund has already been decided.");
    if (decision === "reject") await notify(sql, r.requested_by, { template: "refund.rejected", title: "Refund request declined", body: note!, link: "/account/orders" });
    await audit(sql, { actorId: admin.id, action: `refund.${decision}`, targetType: "refund", targetId: refundId, reason: note });
  });
  if (decision === "approve") await sendRefund(refundId);
}

/** Send an approved refund to the provider. Safe to call again for a refund still marked approved. */
export async function sendRefund(refundId: string): Promise<void> {
  const admin = await requirePermission("finance.manage");
  const r = await asService((sql) =>
    one<{ reference: string; amount_minor: number }>(
      sql,
      `update commerce.refunds r set status = 'processing', reviewed_by = coalesce(reviewed_by, $2) from commerce.payment_intents pi
        where r.id = $1 and r.status = 'approved' and pi.id = r.payment_intent_id returning pi.reference, r.amount_minor`,
      [refundId, admin.id],
    ),
  );
  if (!r) throw new UserError("Only approved refunds can be sent.");
  try {
    const res = await paymentProvider().refund({ reference: r.reference, amountMinor: r.amount_minor });
    await asService(async (sql) => {
      await sql.query("update commerce.refunds set provider_reference = $2 where id = $1", [refundId, res.providerReference]);
      if (res.status === "processed") await completeRefund(sql, refundId);
      if (res.status === "failed") await sql.query("update commerce.refunds set status = 'failed' where id = $1", [refundId]);
    });
  } catch (err) {
    // Provider didn't accept it: put it back so finance can retry.
    await asService((sql) => sql.query("update commerce.refunds set status = 'approved' where id = $1 and status = 'processing'", [refundId]));
    throw err;
  }
}

/**
 * Money has left: reverse the vendor's or provider's share and the commission in proportion to the amount refunded.
 * If their share was already paid out (or settled by split), it becomes a recovery from their next payout.
 */
async function completeRefund(sql: Sql, refundId: string) {
  const r = await one<{ order_id: string | null; vendor_order_id: string | null; booking_id: string | null; amount_minor: number; currency: string; requested_by: string }>(
    sql, "update commerce.refunds set status = 'completed' where id = $1 and status = 'processing' returning order_id, vendor_order_id, booking_id, amount_minor, currency, requested_by", [refundId]);
  if (!r) return;
  const amount = Number(r.amount_minor);
  if (r.booking_id) {
    const b = (await one<{ provider_id: string; price_minor: number; commission_minor: number; number: string; status: string; paid_out: boolean; rev_net: number; rev_comm: number; done: number }>(
      sql,
      `select b.provider_id, b.price_minor, b.commission_minor, b.number, b.status,
              (b.payout_id is not null and po.status not in ('failed', 'cancelled')) paid_out,
              coalesce(sum(f.net_reversed_minor), 0)::bigint rev_net, coalesce(sum(f.commission_reversed_minor), 0)::bigint rev_comm, coalesce(sum(f.amount_minor), 0)::bigint done
         from commerce.bookings b left join commerce.payouts po on po.id = b.payout_id
         left join commerce.refunds f on f.booking_id = b.id and f.status = 'completed' and f.id <> $2
        where b.id = $1 group by b.id, po.status`, [r.booking_id, refundId]))!;
    const comm = refundShare(Number(b.commission_minor), Number(b.price_minor), amount, Number(b.rev_comm));
    const net = amount - comm;
    await post(sql, [
      { account: "provider_payable", amountMinor: net, providerId: b.provider_id },
      { account: "platform_commission", amountMinor: comm, providerId: b.provider_id },
      { account: "provider_clearing", amountMinor: -amount },
    ], { type: "refund", id: refundId, currency: r.currency });
    await sql.query("update commerce.refunds set net_reversed_minor = $2, commission_reversed_minor = $3 where id = $1", [refundId, net, comm]);
    if (b.paid_out && net > 0) await sql.query("insert into commerce.recoveries (provider_id, amount_minor, currency, reason, refund_id) values ($1, $2, $3, $4, $5)", [b.provider_id, net, r.currency, `Refund on ${b.number} after payout`, refundId]);
    const full = Number(b.done) + amount >= Number(b.price_minor);
    await sql.query("update commerce.bookings set payment_status = $2, status = case when $2 = 'refunded' and status <> 'completed' then 'refunded' else status end where id = $1",
      [r.booking_id, full ? "refunded" : "partially_refunded"]);
    await sql.query("insert into commerce.booking_events (booking_id, from_status, to_status, note) values ($1, $2, $3, $4)", [r.booking_id, b.status, full && b.status !== "completed" ? "refunded" : b.status, `Refunded ${money(amount, r.currency)}`]);
    await notify(sql, r.requested_by, { template: "refund.completed", title: "Refund sent", body: `${money(amount, r.currency)} for booking ${b.number} is on its way back to your payment method.`, link: `/account/bookings` });
    return;
  }
  if (!r.vendor_order_id) {
    // A late order payment refunded in full: nothing was owed to any vendor (see the order payment handler).
    await post(sql, [{ account: "refunds_payable", amountMinor: amount }, { account: "provider_clearing", amountMinor: -amount }], { type: "refund", id: refundId, currency: r.currency });
    await notify(sql, r.requested_by, { template: "refund.completed", title: "Refund sent", body: `${money(amount, r.currency)} is on its way back to your payment method.`, link: `/account/orders/${r.order_id}` });
    return;
  }
  const vo = (await one<{ vendor_id: string; number: string; total: number; commission: number; settled: boolean; rev_comm: number; done: number }>(
    sql,
    `select vo.vendor_id, vo.number, vo.subtotal_minor - vo.discount_minor + vo.delivery_minor total, vo.commission_minor commission,
            (vo.settled_via = 'split' or (vo.payout_id is not null and po.status not in ('failed', 'cancelled'))) settled,
            coalesce((select sum(commission_reversed_minor) from commerce.refunds f where f.vendor_order_id = vo.id and f.status = 'completed' and f.id <> $2), 0)::bigint rev_comm,
            coalesce((select sum(amount_minor) from commerce.refunds f where f.vendor_order_id = vo.id and f.status = 'completed' and f.id <> $2), 0)::bigint done
       from commerce.vendor_orders vo left join commerce.payouts po on po.id = vo.payout_id where vo.id = $1`, [r.vendor_order_id, refundId]))!;
  const comm = refundShare(Number(vo.commission), Number(vo.total), amount, Number(vo.rev_comm));
  const net = amount - comm;
  await post(sql, [
    { account: "vendor_payable", amountMinor: net, vendorId: vo.vendor_id },
    { account: "platform_commission", amountMinor: comm, vendorId: vo.vendor_id },
    { account: "provider_clearing", amountMinor: -amount },
  ], { type: "refund", id: refundId, currency: r.currency });
  await sql.query("update commerce.refunds set net_reversed_minor = $2, commission_reversed_minor = $3 where id = $1", [refundId, net, comm]);
  if (vo.settled && net > 0) {
    await sql.query("insert into commerce.recoveries (vendor_id, amount_minor, currency, reason, refund_id) values ($1, $2, $3, $4, $5)", [vo.vendor_id, net, r.currency, `Refund on ${vo.number} after settlement`, refundId]);
    await notify(sql, await vendorMembers(sql, vo.vendor_id), { template: "payout.recovery", title: `Refund on ${vo.number}`, body: `${money(net, r.currency)} will be deducted from your next payout.`, link: "/vendor/payouts" });
  }
  const full = Number(vo.done) + amount >= Number(vo.total);
  if (full) await sql.query("update commerce.vendor_orders set fulfilment_status = case when fulfilment_status = 'delivered' then fulfilment_status else 'cancelled' end where id = $1", [r.vendor_order_id]);
  const left = await one<{ n: number }>(
    sql,
    `select count(*)::int n from commerce.vendor_orders vo where order_id = $1
        and coalesce((select sum(amount_minor) from commerce.refunds f where f.vendor_order_id = vo.id and f.status = 'completed'), 0) < vo.subtotal_minor - vo.discount_minor + vo.delivery_minor`, [r.order_id]);
  await sql.query("update commerce.orders set payment_status = $2, status = case when $2 = 'refunded' then 'refunded' else status end where id = $1",
    [r.order_id, left!.n === 0 ? "refunded" : "partially_refunded"]);
  await sql.query("insert into commerce.order_events (order_id, vendor_order_id, to_status, note) values ($1, $2, $3, $4)", [r.order_id, r.vendor_order_id, full ? "refunded" : "partially_refunded", money(amount, r.currency)]);
  await notify(sql, r.requested_by, { template: "refund.completed", title: "Refund sent", body: `${money(amount, r.currency)} is on its way back to your payment method.`, link: `/account/orders/${r.order_id}` });
}

/** Open a refund for a paid booking: the remaining amount by default, or part of it. */
export async function openBookingRefund(sql: Sql, bookingId: string, reason: string, requestedBy: string, status: "requested" | "approved", amountMinor?: number): Promise<string> {
  const b = await one<{ price_minor: number; currency: string; intent_id: string | null; claimed: number; open: boolean }>(
    sql,
    `select b.price_minor, b.currency, (select id from commerce.payment_intents where purpose = 'booking' and purpose_id = b.id and status = 'succeeded' limit 1) intent_id,
            coalesce((select sum(amount_minor) from commerce.refunds r where r.booking_id = b.id and r.status = any($2::text[])), 0)::bigint claimed,
            exists (select 1 from commerce.refunds r where r.booking_id = b.id and r.status = any($3::text[])) open
       from commerce.bookings b where b.id = $1 and b.payment_status in ('paid', 'partially_refunded') for update of b`,
    [bookingId, CLAIMED, OPEN.filter((s) => s !== "completed")]);
  if (!b?.intent_id) throw new UserError("This booking can't be refunded here. Contact BMTech support.");
  if (b.open) throw new UserError("A refund for this booking is already open.");
  const left = Number(b.price_minor) - Number(b.claimed);
  const amount = amountMinor ?? left;
  if (left <= 0) throw new UserError("This booking has already been refunded in full.");
  if (!Number.isInteger(amount) || amount <= 0 || amount > left) throw new UserError(`Refund up to ${money(left, b.currency)}.`, { amount: "Too much or not a valid amount." });
  const r = (await one<{ id: string }>(sql,
    "insert into commerce.refunds (payment_intent_id, booking_id, amount_minor, currency, reason, status, requested_by) values ($1, $2, $3, $4, $5, $6, $7) returning id",
    [b.intent_id, bookingId, amount, b.currency, reason, status, requestedBy]))!;
  await notify(sql, await adminsWith(sql, "finance.manage"), { template: "refund.review", title: `Booking refund ${status === "approved" ? "to send" : "requested"}: ${money(amount, b.currency)}`, body: reason, link: `/admin/finance?refund=${r.id}` });
  return r.id;
}

onProviderEvent("refund.processed", async (chargeRef) =>
  asService(async (sql) => {
    const r = await one<{ id: string }>(sql,
      "select r.id from commerce.refunds r join commerce.payment_intents pi on pi.id = r.payment_intent_id where pi.reference = $1 and r.status = 'processing' order by r.created_at limit 1", [chargeRef]);
    if (!r) return "noop";
    await completeRefund(sql, r.id);
    return "refund:completed";
  }));

onProviderEvent("refund.failed", async (chargeRef) =>
  asService(async (sql) => {
    const r = await one<{ id: string }>(sql,
      "update commerce.refunds r set status = 'failed' from commerce.payment_intents pi where pi.id = r.payment_intent_id and pi.reference = $1 and r.status = 'processing' returning r.id", [chargeRef]);
    if (r) await notify(sql, await adminsWith(sql, "finance.manage"), { template: "refund.failed", title: "A refund failed at the provider", body: "Check it in Finance and retry or refund manually.", link: `/admin/finance?refund=${r.id}` });
    return r ? "refund:failed" : "noop";
  }));
