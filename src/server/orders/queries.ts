import "server-only";
import type { Viewer } from "@/server/auth/session";
import { asService, asUser, one } from "@/server/db";

export interface OrderSummary { id: string; number: string; status: string; payment_status: string; total_minor: number; currency: string; created_at: Date; expires_at: Date; items: number }
export interface VendorPart {
  id: string; number: string; vendor_id: string; store_name: string; store_slug: string; fulfilment_status: string; subtotal_minor: number; delivery_minor: number;
  commission_minor: number; vendor_net_minor: number; carrier: string | null; tracking_number: string | null; shipped_at: Date | null; delivered_at: Date | null;
  refund_status: string | null; payout_status: string | null; needs_acceptance: boolean;
  items: { product_name: string; variant_name: string; sku: string; unit_price_minor: number; quantity: number; line_total_minor: number; product_slug: string }[];
}
export interface OrderEvent { from_status: string | null; to_status: string; note: string | null; created_at: Date; vendor_order_id: string | null }

const PARTS_SQL = `
  select vo.id, vo.number, vo.vendor_id, s.name store_name, s.slug store_slug, vo.fulfilment_status, vo.subtotal_minor, vo.delivery_minor, vo.commission_minor, vo.vendor_net_minor,
         vo.carrier, vo.tracking_number, vo.shipped_at, vo.delivered_at,
         (select r.status from commerce.refunds r where r.vendor_order_id = vo.id order by r.created_at desc limit 1) refund_status,
         (select p.status from commerce.payouts p where p.id = vo.payout_id) payout_status,
         (vo.customer_accepted_at is null and ((select o2.source = 'quote' from commerce.orders o2 where o2.id = vo.order_id) or exists (
            select 1 from commerce.order_items i2 join products p2 on p2.id = i2.product_id join categories c2 on c2.id = p2.category_id
             where i2.vendor_order_id = vo.id and (c2.slug like 'custom-%' or p2.attributes->>'build' = 'Custom-made')))) needs_acceptance,
         coalesce((select json_agg(json_build_object('product_name', i.product_name, 'variant_name', i.variant_name, 'sku', i.sku, 'unit_price_minor', i.unit_price_minor,
                   'quantity', i.quantity, 'line_total_minor', i.line_total_minor, 'product_slug', pr.slug) order by i.product_name)
                   from commerce.order_items i join products pr on pr.id = i.product_id where i.vendor_order_id = vo.id), '[]') items
    from commerce.vendor_orders vo join stores s on s.vendor_id = vo.vendor_id`;

/** Customer's own orders, read under RLS. */
export function myOrders(viewer: Viewer): Promise<OrderSummary[]> {
  return asUser(viewer.id, (sql) =>
    sql.query<OrderSummary>(
      `select o.id, o.number, o.status, o.payment_status, o.total_minor, o.currency, o.created_at, o.expires_at,
              (select coalesce(sum(quantity), 0)::int from commerce.order_items where order_id = o.id) items
         from commerce.orders o where o.customer_id = $1 order by o.created_at desc limit 100`,
      [viewer.id],
    ),
  );
}

/** One order with its vendor parts. Customer sees their own; admins with orders.manage see any. */
export async function orderDetail(viewer: Viewer, orderId: string) {
  const admin = viewer.permissions.has("orders.manage");
  return asService(async (sql) => {
    const order = await one<OrderSummary & { customer_id: string; email: string; phone: string; shipping_address: Record<string, string>; subtotal_minor: number; delivery_minor: number; paid_at: Date | null }>(
      sql,
      `select o.id, o.number, o.status, o.payment_status, o.total_minor, o.subtotal_minor, o.delivery_minor, o.currency, o.created_at, o.expires_at, o.paid_at,
              o.customer_id, o.email, o.phone, o.shipping_address, 0 items
         from commerce.orders o where o.id = $1 and ($2 or o.customer_id = $3)`,
      [orderId, admin, viewer.id],
    );
    if (!order) return null;
    const parts = await sql.query<VendorPart>(`${PARTS_SQL} where vo.order_id = $1 order by vo.number`, [orderId]);
    const events = await sql.query<OrderEvent>("select from_status, to_status, note, created_at, vendor_order_id from commerce.order_events where order_id = $1 order by created_at, id", [orderId]);
    return { order, parts, events };
  });
}

/** A vendor's orders (paid and later; unpaid baskets aren't the vendor's business yet). */
export function vendorOrders(vendorId: string, status?: string) {
  return asService((sql) =>
    sql.query<{ id: string; number: string; fulfilment_status: string; subtotal_minor: number; vendor_net_minor: number; currency: string; created_at: Date; items: number; recipient: string; city: string }>(
      `select vo.id, vo.number, vo.fulfilment_status, vo.subtotal_minor, vo.vendor_net_minor, o.currency, o.created_at,
              (select sum(quantity)::int from commerce.order_items where vendor_order_id = vo.id) items, o.shipping_address->>'recipient' recipient, o.shipping_address->>'city' city
         from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id
        where vo.vendor_id = $1 and vo.fulfilment_status <> 'awaiting_payment' and ($2::text is null or vo.fulfilment_status = $2)
        order by o.created_at desc limit 200`,
      [vendorId, status ?? null],
    ),
  );
}

/** A vendor sees only its own part of a shared order: its items, and the delivery details it needs. */
export async function vendorOrderDetail(vendorId: string, vendorOrderId: string) {
  return asService(async (sql) => {
    const part = await one<VendorPart & { order_id: string; currency: string; created_at: Date; shipping_address: Record<string, string>; email: string }>(
      sql, `${PARTS_SQL.replace("select vo.id,", "select vo.order_id, o.currency, o.created_at, o.shipping_address, o.email, vo.id,")} join commerce.orders o on o.id = vo.order_id
             where vo.id = $1 and vo.vendor_id = $2 and vo.fulfilment_status <> 'awaiting_payment'`, [vendorOrderId, vendorId]);
    if (!part) return null;
    const events = await sql.query<OrderEvent>("select from_status, to_status, note, created_at, vendor_order_id from commerce.order_events where vendor_order_id = $1 order by created_at, id", [vendorOrderId]);
    return { part, events };
  });
}

/** What a vendor has earned, what's waiting, and what's been paid, straight from the ledger and order state. */
export function vendorEarnings(vendorId: string) {
  return asService(async (sql) => {
    const byState = await sql.query<{ currency: string; state: string; amount: number }>(
      `select o.currency,
              case when p.status = 'paid' then 'paid' when p.status in ('pending_approval', 'approved', 'processing') then 'in_payout'
                   when vo.fulfilment_status = 'delivered' then 'on_hold' else 'in_progress' end state,
              sum(vo.vendor_net_minor)::bigint amount
         from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id left join commerce.payouts p on p.id = vo.payout_id
        where vo.vendor_id = $1 and o.payment_status in ('paid', 'partially_refunded') and vo.fulfilment_status <> 'cancelled'
          and not exists (select 1 from commerce.refunds r where r.vendor_order_id = vo.id and r.status = 'completed')
        group by 1, 2`,
      [vendorId],
    );
    const payouts = await sql.query<{ id: string; number: string; amount_minor: number; currency: string; status: string; created_at: Date; failure_reason: string | null }>(
      "select id, number, amount_minor, currency, status, created_at, failure_reason from commerce.payouts where vendor_id = $1 order by created_at desc limit 50", [vendorId]);
    const account = await one<{ method: string; account_name: string; masked_number: string; bank_code: string | null; updated_at: Date }>(
      sql, "select method, account_name, masked_number, bank_code, updated_at from vendor_payout_accounts where vendor_id = $1", [vendorId]);
    return { byState, payouts, account };
  });
}
