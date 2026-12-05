import "server-only";
import { asService } from "@/server/db";

/**
 * Money figures straight from orders and the ledger, kept apart:
 * GMV is what customers paid for goods; vendor earnings are owed to vendors; platform income is
 * commission plus subscriptions. Nothing here is estimated.
 */
export function financeSummary(from: Date, to: Date) {
  return asService(async (sql) => {
    const gmv = await sql.query<{ currency: string; amount: number; orders: number }>(
      "select currency, sum(total_minor)::bigint amount, count(*)::int orders from commerce.orders where paid_at >= $1 and paid_at < $2 group by currency", [from, to]);
    const ledger = await sql.query<{ currency: string; account: string; amount: number }>(
      `select currency, account, -sum(amount_minor)::bigint amount from commerce.ledger_entries
        where created_at >= $1 and created_at < $2 and account in ('vendor_payable', 'platform_commission', 'subscription_revenue', 'payment_fees', 'provider_payable') and (account <> 'vendor_payable' or ref_type = 'order')
        group by currency, account`, [from, to]);
    const bookings = await sql.query<{ currency: string; amount: number }>(
      "select currency, sum(amount_minor)::bigint amount from commerce.payment_intents where purpose = 'booking' and status = 'succeeded' and succeeded_at >= $1 and succeeded_at < $2 group by currency", [from, to]);
    const refunds = await sql.query<{ currency: string; amount: number }>(
      "select currency, sum(amount_minor)::bigint amount from commerce.refunds where status = 'completed' and updated_at >= $1 and updated_at < $2 group by currency", [from, to]);
    const payouts = await sql.query<{ currency: string; amount: number }>(
      "select currency, sum(amount_minor)::bigint amount from commerce.payouts where status = 'paid' and updated_at >= $1 and updated_at < $2 group by currency", [from, to]);
    const owed = await sql.query<{ currency: string; amount: number }>(
      "select currency, -sum(amount_minor)::bigint amount from commerce.ledger_entries where account in ('vendor_payable', 'provider_payable') group by currency");
    return { gmv, bookings, ledger, refunds, payouts, owed };
  });
}
