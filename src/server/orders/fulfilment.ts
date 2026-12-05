import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { assertVendorMember, requirePermission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { notify, vendorMembers } from "@/server/notifications/notify";
import { optionalText, parseForm } from "@/server/validation";

export type Fulfilment = "awaiting_payment" | "pending" | "processing" | "ready_for_dispatch" | "shipped" | "delivered" | "cancelled";

/** Allowed vendor moves. Delivery is confirmed by the customer or an admin, never self-declared by the vendor. */
const VENDOR_MOVES: Record<string, Fulfilment[]> = {
  pending: ["processing", "cancelled"],
  processing: ["ready_for_dispatch", "shipped", "cancelled"],
  ready_for_dispatch: ["shipped"],
};

export const LABELS: Record<Fulfilment, string> = {
  awaiting_payment: "Awaiting payment", pending: "New", processing: "Processing", ready_for_dispatch: "Ready for dispatch",
  shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled",
};

/** Roll the vendor parts up into the customer-facing order status. */
async function syncOrderStatus(sql: Sql, orderId: string) {
  const rows = await sql.query<{ s: Fulfilment }>("select fulfilment_status s from commerce.vendor_orders where order_id = $1", [orderId]);
  const live = rows.map((r) => r.s).filter((s) => s !== "cancelled");
  const order = await one<{ status: string }>(sql, "select status from commerce.orders where id = $1", [orderId]);
  if (!order || ["pending_payment", "expired", "refunded"].includes(order.status)) return;
  const rank: Fulfilment[] = ["pending", "processing", "ready_for_dispatch", "shipped", "delivered"];
  let next: string;
  if (!live.length) next = "cancelled";
  else {
    const lowest = live.reduce((m, s) => (rank.indexOf(s) < rank.indexOf(m) ? s : m), "delivered" as Fulfilment);
    next = lowest === "pending" ? "paid" : lowest;
  }
  if (next !== order.status) {
    await sql.query("update commerce.orders set status = $2 where id = $1", [orderId, next]);
    await sql.query("insert into commerce.order_events (order_id, from_status, to_status) values ($1, $2, $3)", [orderId, order.status, next]);
  }
}

const shipSchema = z.object({ carrier: optionalText(80), trackingNumber: optionalText(80), note: optionalText(500) });

export async function advanceVendorOrder(viewer: Viewer, vendorOrderId: string, to: Fulfilment, data: FormData | Record<string, string> = {}): Promise<void> {
  const input = parseForm(shipSchema, data);
  await asService(async (sql) => {
    const vo = await one<{ vendor_id: string; order_id: string; number: string; fulfilment_status: string; customer_id: string }>(
      sql,
      `select vo.vendor_id, vo.order_id, vo.number, vo.fulfilment_status, o.customer_id from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id
        where vo.id = $1 for update of vo`,
      [vendorOrderId],
    );
    if (!vo) throw new UserError("Order not found.");
    assertVendorMember(viewer, vo.vendor_id);
    if (!VENDOR_MOVES[vo.fulfilment_status]?.includes(to)) throw new UserError(`An order that is ${LABELS[vo.fulfilment_status as Fulfilment].toLowerCase()} can't be marked ${LABELS[to].toLowerCase()}.`);
    if (to === "cancelled" && !input.note) throw new UserError("Tell the customer why you're cancelling.", { note: "Required when cancelling." });
    await sql.query(
      `update commerce.vendor_orders set fulfilment_status = $2, carrier = coalesce($3, carrier), tracking_number = coalesce($4, tracking_number),
              shipped_at = case when $2 = 'shipped' then now() else shipped_at end where id = $1`,
      [vendorOrderId, to, input.carrier, input.trackingNumber],
    );
    await sql.query("insert into commerce.order_events (order_id, vendor_order_id, from_status, to_status, actor_id, note) values ($1, $2, $3, $4, $5, $6)",
      [vo.order_id, vendorOrderId, vo.fulfilment_status, to, viewer.id, input.note]);
    if (to === "cancelled") {
      // The vendor can't supply: release stock and refund this part in full automatically.
      const items = await sql.query<{ variant_id: string; quantity: number }>("select variant_id, quantity from commerce.order_items where vendor_order_id = $1 and variant_id is not null", [vendorOrderId]);
      for (const i of items) {
        await sql.query("update product_variants set stock = stock + $2 where id = $1 and track_stock", [i.variant_id, i.quantity]);
        await sql.query("insert into inventory_movements (variant_id, delta, reason, ref_id, actor_id) values ($1, $2, 'order_released', $3, $4)", [i.variant_id, i.quantity, vo.order_id, viewer.id]);
      }
      const { openRefund } = await import("./refunds");
      await openRefund(sql, vendorOrderId, `Cancelled by seller: ${input.note}`, vo.customer_id, "approved");
    }
    await syncOrderStatus(sql, vo.order_id);
    const msg: Partial<Record<Fulfilment, string>> = {
      processing: "The seller is preparing your items.",
      shipped: `Your items are on the way${input.carrier ? ` with ${input.carrier}` : ""}${input.trackingNumber ? ` (tracking ${input.trackingNumber})` : ""}.`,
      cancelled: `The seller cancelled this part of your order: ${input.note}. A full refund for it has been started.`,
    };
    if (msg[to]) await notify(sql, vo.customer_id, { template: `vendor_order.${to}`, title: `${vo.number}: ${LABELS[to]}`, body: msg[to]!, link: `/account/orders/${vo.order_id}` });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: `vendor_order.${to}`, targetType: "vendor_order", targetId: vendorOrderId });
  });
}

/** The customer (or an admin with orders.manage) confirms delivery. This starts the payout hold. */
export async function confirmDelivery(viewer: Viewer, vendorOrderId: string): Promise<void> {
  const asAdmin = viewer.permissions.has("orders.manage");
  if (asAdmin) await requirePermission("orders.manage");
  await asService(async (sql) => {
    const vo = await one<{ order_id: string; fulfilment_status: string; customer_id: string; number: string }>(
      sql, "select vo.order_id, vo.fulfilment_status, o.customer_id, vo.number from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id where vo.id = $1 for update of vo", [vendorOrderId]);
    if (!vo || (!asAdmin && vo.customer_id !== viewer.id)) throw new UserError("Order not found.");
    if (!["shipped", "ready_for_dispatch"].includes(vo.fulfilment_status)) throw new UserError("Only shipped items can be marked delivered.");
    // A customer confirming delivery also accepts the item; that releases custom and quoted items for payout.
    await sql.query("update commerce.vendor_orders set fulfilment_status = 'delivered', delivered_at = now(), customer_accepted_at = case when $2 then now() end where id = $1",
      [vendorOrderId, vo.customer_id === viewer.id]);
    await sql.query("insert into commerce.order_events (order_id, vendor_order_id, from_status, to_status, actor_id, note) values ($1, $2, $3, 'delivered', $4, $5)",
      [vo.order_id, vendorOrderId, vo.fulfilment_status, viewer.id, asAdmin && vo.customer_id !== viewer.id ? "Confirmed by BMTech" : "Confirmed by customer"]);
    await syncOrderStatus(sql, vo.order_id);
    await audit(sql, { actorId: viewer.id, actorKind: asAdmin ? "admin" : "user", action: "vendor_order.delivered", targetType: "vendor_order", targetId: vendorOrderId });
  });
}

/**
 * Acceptance of a delivered custom-made or quoted item (Route B). The customer accepts it themselves; BMTech staff may
 * record acceptance only with a note of the evidence (e.g. a signed fitting form). Until then the vendor is not paid.
 */
export async function acceptItem(viewer: Viewer, vendorOrderId: string, note?: string): Promise<void> {
  const asAdmin = viewer.permissions.has("orders.manage");
  if (asAdmin) await requirePermission("orders.manage");
  await asService(async (sql) => {
    const vo = await one<{ order_id: string; customer_id: string; fulfilment_status: string; customer_accepted_at: Date | null; vendor_id: string; number: string }>(
      sql, "select vo.order_id, o.customer_id, vo.fulfilment_status, vo.customer_accepted_at, vo.vendor_id, vo.number from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id where vo.id = $1 for update of vo", [vendorOrderId]);
    const self = vo?.customer_id === viewer.id;
    if (!vo || (!self && !asAdmin)) throw new UserError("Order not found.");
    if (!self) {
      if (!note || note.trim().length < 10) throw new UserError("Record the evidence of acceptance.", { note: "At least 10 characters." });
    }
    if (vo.fulfilment_status !== "delivered") throw new UserError("Only delivered items can be accepted.");
    if (vo.customer_accepted_at) throw new UserError("This item has already been accepted.");
    await sql.query("update commerce.vendor_orders set customer_accepted_at = now() where id = $1", [vendorOrderId]);
    await sql.query("insert into commerce.order_events (order_id, vendor_order_id, from_status, to_status, actor_id, note) values ($1, $2, 'delivered', 'delivered', $3, $4)",
      [vo.order_id, vendorOrderId, viewer.id, self ? "Accepted by customer" : `Acceptance recorded by BMTech: ${note!.trim()}`]);
    await notify(sql, await vendorMembers(sql, vo.vendor_id), { template: "vendor_order.accepted", title: `${vo.number} accepted`, body: "The customer has accepted the item. It joins the next payout after the hold period.", link: `/vendor/orders/${vendorOrderId}` });
    await audit(sql, { actorId: viewer.id, actorKind: self ? "user" : "admin", action: "vendor_order.accepted", targetType: "vendor_order", targetId: vendorOrderId, reason: note ?? null });
  });
}

export { syncOrderStatus };
