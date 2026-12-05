import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import type { Viewer } from "@/server/auth/session";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { notify, vendorMembers } from "@/server/notifications/notify";
import { createIntent, registerPurpose, startCheckout, type Intent } from "@/server/payments/intents";
import { post } from "@/server/payments/ledger";
import type { ChargeResult } from "@/server/payments/provider";
import { getSetting } from "@/server/settings";
import { productCommission, type Commission } from "@/server/commission";
import { decideRoute, type RouteDecision } from "@/server/payments/routing";
import { optionalText, parseForm, phone, text } from "@/server/validation";
import { money } from "@/lib/format";
import { rateLimit } from "@/server/rate-limit";

/** How an order is collected: quotations and custom-made items are settled after acceptance; standard goods may split. */
export async function orderRoute(sql: Sql, orderId: string): Promise<RouteDecision> {
  const parts = await sql.query<{ vendor_id: string; net: number; custom: boolean; quote: boolean }>(
    `select vo.vendor_id, vo.vendor_net_minor net, o.source = 'quote' quote,
            exists (select 1 from commerce.order_items i join products p on p.id = i.product_id join categories c on c.id = p.category_id
                     where i.vendor_order_id = vo.id and (c.slug like 'custom-%' or p.attributes->>'build' = 'Custom-made')) custom
       from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id where vo.order_id = $1 order by vo.number`, [orderId]);
  if (parts.some((p) => p.quote)) return decideRoute(sql, "order_quote");
  return decideRoute(sql, "order_fixed", parts.map((p) => ({ vendorId: p.vendor_id, netMinor: Number(p.net), custom: p.custom })));
}

export const addressSchema = z.object({
  recipient: text(2, 120, "Recipient name"),
  phone,
  line1: text(3, 200, "Address"),
  line2: optionalText(200),
  city: text(2, 80, "Town or city"),
  region: optionalText(80),
});

/**
 * Turn the cart into an order split by vendor, reserving stock atomically.
 * Prices and commission are taken from the database at this moment, never from the browser.
 */
export async function placeOrder(viewer: Viewer, data: FormData): Promise<{ orderId: string; checkoutUrl: string }> {
  await rateLimit(`checkout:${viewer.id}`, 30, 3600);
  const address = parseForm(addressSchema, data);
  const { order, intent } = await asService(async (sql) => {
    const windowMinutes = await getSetting(sql, "orders.payment_window_minutes");
    const lines = await sql.query<{
      item_id: string; variant_id: string; quantity: number; product_id: string; product_name: string; variant_name: string; sku: string;
      price_minor: number | null; compare_at_minor: number | null; currency: string; vendor_id: string; category_id: string; delivery_fee_minor: number; visible: boolean; selling_mode: string; is_active: boolean;
    }>(
      `select i.id item_id, i.variant_id, i.quantity, p.id product_id, p.name product_name, v.name variant_name, v.sku, v.price_minor, v.compare_at_minor,
              p.currency, p.vendor_id, p.category_id, s.delivery_fee_minor, app.product_visible(p) visible, p.selling_mode, v.is_active
         from commerce.cart_items i join commerce.carts c on c.id = i.cart_id
         join product_variants v on v.id = i.variant_id join products p on p.id = v.product_id join stores s on s.id = p.store_id
        where c.user_id = $1 and not i.saved_for_later order by p.vendor_id, i.added_at
        for update of v`,
      [viewer.id],
    );
    if (!lines.length) throw new UserError("Your cart is empty.");
    const bad = lines.find((l) => !l.visible || !l.is_active || l.price_minor == null || l.selling_mode === "quote");
    if (bad) throw new UserError(`“${bad.product_name}” is no longer available. Remove it from your cart to continue.`);
    const currencies = new Set(lines.map((l) => l.currency));
    if (currencies.size > 1) throw new UserError("Items priced in different currencies can't be paid together.");
    const currency = lines[0].currency;

    // Reserve stock: a conditional decrement can't oversell, even with concurrent checkouts.
    for (const l of lines) {
      const ok = await one(sql, "update product_variants set stock = stock - $2 where id = $1 and (not track_stock or stock >= $2) returning id", [l.variant_id, l.quantity]);
      if (!ok) throw new UserError(`Not enough stock for “${l.product_name}”. Lower the quantity and try again.`);
    }

    const byVendor = new Map<string, typeof lines>();
    for (const l of lines) byVendor.set(l.vendor_id, [...(byVendor.get(l.vendor_id) ?? []), l]);
    const subtotal = lines.reduce((s, l) => s + l.price_minor! * l.quantity, 0);
    const delivery = [...byVendor.values()].reduce((s, ls) => s + ls[0].delivery_fee_minor, 0);
    const order = (await one<{ id: string; number: string; total_minor: number; currency: string }>(
      sql,
      `insert into commerce.orders (customer_id, email, phone, shipping_address, currency, subtotal_minor, delivery_minor, total_minor, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(mins => $9)) returning id, number, total_minor, currency`,
      [viewer.id, viewer.email, address.phone, JSON.stringify(address), currency, subtotal, delivery, subtotal + delivery, windowMinutes],
    ))!;
    let n = 0;
    for (const [vendorId, ls] of byVendor) {
      n++;
      const vSubtotal = ls.reduce((s, l) => s + l.price_minor! * l.quantity, 0);
      const lineCommission = new Map<string, Commission>();
      for (const l of ls) lineCommission.set(l.item_id, await productCommission(sql, { vendorId, categoryId: l.category_id, amountMinor: l.price_minor! * l.quantity }));
      const commission = [...lineCommission.values()].reduce((s, c) => s + c.minor, 0);
      const ruleId = [...lineCommission.values()].find((c) => c.ruleId)?.ruleId ?? null;
      const deliveryFee = ls[0].delivery_fee_minor;
      const vo = (await one<{ id: string }>(
        sql,
        `insert into commerce.vendor_orders (order_id, vendor_id, number, subtotal_minor, delivery_minor, commission_minor, vendor_net_minor, commission_rule_id)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [order.id, vendorId, `${order.number}-${n}`, vSubtotal, deliveryFee, commission, vSubtotal + deliveryFee - commission, ruleId],
      ))!;
      for (const l of ls) {
        await sql.query(
          `insert into commerce.order_items (order_id, vendor_order_id, product_id, variant_id, product_name, variant_name, sku, unit_price_minor, compare_at_minor, quantity, line_total_minor,
                                             commission_minor, commission_bps, commission_rule_id)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [order.id, vo.id, l.product_id, l.variant_id, l.product_name, l.variant_name, l.sku, l.price_minor, l.compare_at_minor, l.quantity, l.price_minor! * l.quantity,
            lineCommission.get(l.item_id)!.minor, lineCommission.get(l.item_id)!.bps, lineCommission.get(l.item_id)!.ruleId],
        );
        await sql.query("insert into inventory_movements (variant_id, delta, reason, ref_id, actor_id) values ($1, $2, 'order_reserved', $3, $4)", [l.variant_id, -l.quantity, order.id, viewer.id]);
      }
    }
    await sql.query("delete from commerce.cart_items where id = any($1::uuid[])", [lines.map((l) => l.item_id)]);
    // Remember the first delivery address so the next checkout is prefilled.
    await sql.query(
      `insert into addresses (user_id, recipient, phone, line1, line2, city, region, is_default)
       select $1, $2, $3, $4, $5, $6, $7, true where not exists (select 1 from addresses where user_id = $1)`,
      [viewer.id, address.recipient, address.phone, address.line1, address.line2 ?? null, address.city, address.region ?? null],
    );
    await sql.query("insert into commerce.order_events (order_id, to_status, actor_id) values ($1, 'pending_payment', $2)", [order.id, viewer.id]);
    const intent = await createIntent(sql, { purpose: "order", purposeId: order.id, userId: viewer.id, amountMinor: order.total_minor, currency: order.currency, route: await orderRoute(sql, order.id) });
    return { order, intent };
  });
  return { orderId: order.id, checkoutUrl: await startCheckout(intent, viewer.email) };
}

/** Pay again for an order still inside its payment window (e.g. after a failed M-Pesa prompt). */
export async function retryPayment(viewer: Viewer, orderId: string): Promise<string> {
  const intent = await asService(async (sql) => {
    const o = await one<{ status: string; total_minor: number; currency: string; expires_at: Date }>(
      sql, "select status, total_minor, currency, expires_at from commerce.orders where id = $1 and customer_id = $2 for update", [orderId, viewer.id]);
    if (!o) throw new UserError("Order not found.");
    if (o.status !== "pending_payment" || o.expires_at <= new Date()) throw new UserError("This order can no longer be paid. Add the items to your cart again.");
    return createIntent(sql, { purpose: "order", purposeId: orderId, userId: viewer.id, amountMinor: o.total_minor, currency: o.currency, route: await orderRoute(sql, orderId) });
  });
  return startCheckout(intent, viewer.email);
}

async function releaseStock(sql: Sql, orderId: string, reason: "order_released") {
  const items = await sql.query<{ variant_id: string; quantity: number }>("select variant_id, quantity from commerce.order_items where order_id = $1 and variant_id is not null", [orderId]);
  for (const i of items) {
    await sql.query("update product_variants set stock = stock + $2 where id = $1 and track_stock", [i.variant_id, i.quantity]);
    await sql.query("insert into inventory_movements (variant_id, delta, reason, ref_id) values ($1, $2, $3, $4)", [i.variant_id, i.quantity, reason, orderId]);
  }
}

/** Try to take stock again (for a payment that arrived after the order expired). */
async function reReserve(sql: Sql, orderId: string): Promise<boolean> {
  const items = await sql.query<{ variant_id: string; quantity: number }>("select variant_id, quantity from commerce.order_items where order_id = $1 order by variant_id", [orderId]);
  for (const i of items) {
    const ok = await one(sql, "update product_variants set stock = stock - $2 where id = $1 and (not track_stock or stock >= $2) returning id", [i.variant_id, i.quantity]);
    if (!ok) return false;
  }
  for (const i of items) await sql.query("insert into inventory_movements (variant_id, delta, reason, ref_id) values ($1, $2, 'order_reserved', $3)", [i.variant_id, -i.quantity, orderId]);
  return true;
}

async function onOrderPaid(sql: Sql, intent: Intent, result: ChargeResult) {
  const o = await one<{ id: string; number: string; status: string; customer_id: string; total_minor: number; currency: string; quote_id: string | null; quote_open: boolean | null }>(
    sql,
    `select o.id, o.number, o.status, o.customer_id, o.total_minor, o.currency, o.quote_id,
            (select g.status = 'open' from commerce.quotes q join commerce.quote_requests r on r.id = q.request_id join commerce.quote_groups g on g.id = r.group_id where q.id = o.quote_id) quote_open
       from commerce.orders o where o.id = $1 for update`,
    [intent.purpose_id],
  );
  if (!o || o.status === "paid") return;
  const fee = result.feeMinor ?? 0;
  // A quotation already settled with another offer can't be fulfilled twice: refund instead.
  if (o.quote_id && !o.quote_open && o.status === "pending_payment") {
    await sql.query("update commerce.orders set status = 'cancelled' where id = $1", [o.id]);
    o.status = "cancelled";
  }
  if (o.status !== "pending_payment") {
    // Paid after expiry/cancellation. Keep the money only if the stock can still be supplied.
    if (o.status === "expired" && (await reReserve(sql, o.id))) {
      await sql.query("insert into commerce.order_events (order_id, from_status, to_status, note) values ($1, 'expired', 'pending_payment', 'Late payment; stock re-reserved')", [o.id]);
    } else {
      await post(sql, [{ account: "provider_clearing", amountMinor: o.total_minor - fee }, { account: "payment_fees", amountMinor: fee }, { account: "refunds_payable", amountMinor: -o.total_minor }],
        { type: "order", id: o.id, currency: o.currency, memo: `${o.number} late payment to refund` });
      await sql.query(
        "insert into commerce.refunds (payment_intent_id, order_id, amount_minor, currency, reason, status, requested_by) values ($1, $2, $3, $4, 'Payment arrived after the order closed', 'approved', $5)",
        [intent.id, o.id, o.total_minor, o.currency, o.customer_id],
      );
      await notify(sql, o.customer_id, { template: "order.late_payment", title: `Order ${o.number}: payment will be refunded`, body: "Your payment arrived after the order had closed and the items were no longer available. A full refund has been started.", link: `/account/orders/${o.id}` });
      return;
    }
  }
  await sql.query("update commerce.orders set status = 'paid', payment_status = 'paid', paid_at = now() where id = $1", [o.id]);
  await sql.query("update commerce.vendor_orders set fulfilment_status = 'pending' where order_id = $1 and fulfilment_status = 'awaiting_payment'", [o.id]);
  await sql.query("insert into commerce.order_events (order_id, from_status, to_status) values ($1, 'pending_payment', 'paid')", [o.id]);
  if (o.quote_id) await (await import("@/server/quotes/quotes")).finaliseAcceptedQuote(sql, o.quote_id);
  const vos = await sql.query<{ id: string; vendor_id: string; number: string; vendor_net_minor: number; commission_minor: number }>(
    "select id, vendor_id, number, vendor_net_minor, commission_minor from commerce.vendor_orders where order_id = $1", [o.id]);
  // GMV in clearing; what each vendor is owed and the platform's commission are separate accounts.
  await post(sql, [
    { account: "provider_clearing", amountMinor: o.total_minor - fee },
    { account: "payment_fees", amountMinor: fee },
    ...vos.map((v) => ({ account: "vendor_payable" as const, amountMinor: -v.vendor_net_minor, vendorId: v.vendor_id })),
    ...vos.map((v) => ({ account: "platform_commission" as const, amountMinor: -v.commission_minor, vendorId: v.vendor_id })),
  ], { type: "order", id: o.id, currency: o.currency, memo: o.number });
  if (intent.route === "split" && intent.split) {
    // Paystack paid each vendor's share straight to their subaccount: settle those payables now, never by payout.
    const settled = vos.filter((v) => intent.split!.some((s) => s.vendorId === v.vendor_id && s.shareMinor === Number(v.vendor_net_minor)));
    if (settled.length !== vos.length) console.error("split shares no longer match vendor orders", o.id);
    await post(sql, [
      ...settled.map((v) => ({ account: "vendor_payable" as const, amountMinor: Number(v.vendor_net_minor), vendorId: v.vendor_id })),
      { account: "provider_clearing", amountMinor: -settled.reduce((s, v) => s + Number(v.vendor_net_minor), 0) },
    ],
      { type: "split", id: o.id, currency: o.currency, memo: `${o.number} settled by split` });
    await sql.query("update commerce.vendor_orders set settled_via = 'split' where id = any($1::uuid[])", [settled.map((v) => v.id)]);
  }
  await sql.query(
    "update products p set sales_count = sales_count + x.q from (select product_id, sum(quantity)::int q from commerce.order_items where order_id = $1 group by product_id) x where p.id = x.product_id",
    [o.id],
  );
  await notify(sql, o.customer_id, { template: "order.paid", title: `Order ${o.number} confirmed`, body: `Payment of ${money(o.total_minor, o.currency)} received. Each seller will update you as your items ship.`, link: `/account/orders/${o.id}` });
  for (const v of vos) {
    await notify(sql, await vendorMembers(sql, v.vendor_id), { template: "vendor_order.new", title: `New order ${v.number}`, body: "A paid order is ready for you to process.", link: `/vendor/orders/${v.id}` });
  }
}

registerPurpose("order", {
  succeeded: onOrderPaid,
  async failed(sql, intent, reason) {
    const o = await one<{ number: string; customer_id: string; status: string }>(sql, "update commerce.orders set payment_status = 'failed' where id = $1 and status = 'pending_payment' returning number, customer_id, status", [intent.purpose_id]);
    if (o) await notify(sql, o.customer_id, { template: "order.payment_failed", title: `Payment for ${o.number} didn't go through`, body: `${reason.replace(/_/g, " ")}. You can try again from your order until it expires.`, link: `/account/orders/${intent.purpose_id}` });
  },
});

/** Close unpaid orders whose payment window has passed and put their stock back. */
export async function expireUnpaidOrders(now = new Date()): Promise<number> {
  const due = await asService((sql) => sql.query<{ id: string }>("select id from commerce.orders where status = 'pending_payment' and expires_at <= $1 limit 200", [now]));
  for (const { id } of due) {
    await asService(async (sql) => {
      const o = await one<{ number: string; customer_id: string }>(sql, "update commerce.orders set status = 'expired' where id = $1 and status = 'pending_payment' returning number, customer_id", [id]);
      if (!o) return;
      await releaseStock(sql, id, "order_released");
      await sql.query("update commerce.vendor_orders set fulfilment_status = 'cancelled' where order_id = $1", [id]);
      await sql.query("update commerce.payment_intents set status = 'expired' where purpose = 'order' and purpose_id = $1 and status in ('created', 'pending')", [id]);
      await sql.query("insert into commerce.order_events (order_id, from_status, to_status, note) values ($1, 'pending_payment', 'expired', 'Payment window ended')", [id]);
      await notify(sql, o.customer_id, { template: "order.expired", title: `Order ${o.number} closed unpaid`, body: "We didn't receive payment in time, so the items were released.", link: `/account/orders/${id}` });
    });
  }
  return due.length;
}

/** Customer cancels an unpaid order. Paid orders go through a refund request instead. */
export async function cancelUnpaidOrder(viewer: Viewer, orderId: string): Promise<void> {
  await asService(async (sql) => {
    const o = await one(sql, "update commerce.orders set status = 'cancelled' where id = $1 and customer_id = $2 and status = 'pending_payment' returning id", [orderId, viewer.id]);
    if (!o) throw new UserError("Only unpaid orders can be cancelled here.");
    await releaseStock(sql, orderId, "order_released");
    await sql.query("update commerce.vendor_orders set fulfilment_status = 'cancelled' where order_id = $1", [orderId]);
    await sql.query("update commerce.payment_intents set status = 'cancelled' where purpose = 'order' and purpose_id = $1 and status in ('created', 'pending')", [orderId]);
    await sql.query("insert into commerce.order_events (order_id, from_status, to_status, actor_id) values ($1, 'pending_payment', 'cancelled', $2)", [orderId, viewer.id]);
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "order.cancelled", targetType: "order", targetId: orderId });
  });
}
