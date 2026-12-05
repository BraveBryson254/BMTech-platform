import "server-only";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { parseMajor } from "@/lib/format";

/** Finance types an order-part number (ORD-…-1) or booking number; resolve it to the record. */
export async function resolveReference(reference: string): Promise<{ vendorOrderId?: string; bookingId?: string }> {
  await requirePermission("finance.manage");
  const ref = reference.trim().toUpperCase();
  if (!ref) throw new UserError("Enter the order part or booking number.", { reference: "Required." });
  return asService(async (sql) => {
    const vo = await one<{ id: string }>(sql, "select id from commerce.vendor_orders where upper(number) = $1", [ref]);
    if (vo) return { vendorOrderId: vo.id };
    const b = await one<{ id: string }>(sql, "select id from commerce.bookings where upper(number) = $1", [ref]);
    if (b) return { bookingId: b.id };
    const order = await one<{ n: number }>(sql, "select count(*)::int n from commerce.vendor_orders vo join commerce.orders o on o.id = vo.order_id where upper(o.number) = $1", [ref]);
    if (order?.n) throw new UserError("That's a whole order. Use the seller's part number, e.g. " + `${ref}-1.`, { reference: "Use the part number." });
    throw new UserError("No order part or booking has that number.", { reference: "Not found." });
  });
}

export function amountFrom(data: FormData): number {
  const minor = parseMajor(data.get("amount"));
  if (minor == null || minor <= 0) throw new UserError("Please check the highlighted fields.", { amount: "Enter an amount above 0." });
  return minor;
}

/** Commission charged per rule in a period (gross of later refunds), and reversals by refunds in the same period. */
export async function commissionReport(from: Date, to: Date) {
  await requirePermission("finance.view");
  return asService(async (sql) => ({
    byRule: await sql.query<{ scope: string; target: string | null; bps: number | null; currency: string; base: number; charged: number; lines: number }>(
      `with lines as (
         select i.commission_rule_id rule, i.commission_bps bps, o.currency, i.line_total_minor base, i.commission_minor charged
           from commerce.order_items i join commerce.orders o on o.id = i.order_id
          where o.paid_at >= $1 and o.paid_at < $2
         union all
         select b.commission_rule_id, b.commission_bps, b.currency, b.price_minor, b.commission_minor
           from commerce.bookings b
          where b.payment_status <> 'unpaid' and b.created_at >= $1 and b.created_at < $2)
       select coalesce(r.scope, 'none') scope, coalesce(c.name, v.trading_name, sc.name, p.display_name) target, l.bps, l.currency,
              sum(l.base)::bigint base, sum(l.charged)::bigint charged, count(*)::int lines
         from lines l left join commerce.commission_rules r on r.id = l.rule
         left join categories c on c.id = r.category_id left join vendors v on v.id = r.vendor_id
         left join service_categories sc on sc.id = r.service_category_id left join providers p on p.id = r.provider_id
        group by 1, 2, 3, 4 order by charged desc`, [from, to]),
    reversed: await sql.query<{ currency: string; amount: number }>(
      "select currency, sum(commission_reversed_minor)::bigint amount from commerce.refunds where status = 'completed' and updated_at >= $1 and updated_at < $2 group by currency", [from, to]),
  }));
}

/**
 * Link a vendor to the Paystack subaccount BMTech created for them in the Paystack dashboard (code ACCT_…).
 * Only used when split payments are on. Codes are never guessed: finance copies them from Paystack.
 */
export async function setSubaccount(vendorId: string, code: string): Promise<void> {
  const admin = await requirePermission("finance.manage");
  const value = code.trim() || null;
  if (value && !/^ACCT_[A-Za-z0-9]{4,40}$/.test(value)) throw new UserError("Please check the highlighted fields.", { code: "Paystack subaccount codes look like ACCT_xxxxxxxx." });
  await asService(async (sql) => {
    const before = await one<{ code: string | null }>(sql, "select paystack_subaccount_code code from vendor_payout_accounts where vendor_id = $1 for update", [vendorId]);
    if (!before) throw new UserError("The vendor hasn't added payout details yet.");
    await sql.query("update vendor_payout_accounts set paystack_subaccount_code = $2, updated_at = now() where vendor_id = $1", [vendorId, value]);
    await audit(sql, { actorId: admin.id, action: "vendor.subaccount", targetType: "vendor", targetId: vendorId, before: { code: before.code }, after: { code: value } });
  });
}
