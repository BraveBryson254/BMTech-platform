import "server-only";
import { requirePermission } from "@/server/auth/guards";
import { asService, one } from "@/server/db";

export interface MonthRow {
  month: string; currency: string;
  gmv: number; orders: number; booking_payments: number; bookings: number;
  commission: number; subscriptions: number; vendor_earnings: number; provider_earnings: number; refunds: number; payouts: number;
}

/**
 * Month-by-month figures from recorded payments and the ledger only. GMV (customers' order payments),
 * vendor and provider earnings, and platform income (commission + subscriptions) are kept separate.
 */
export async function monthlyReport(months = 12): Promise<MonthRow[]> {
  await requirePermission("finance.view");
  const n = Math.min(Math.max(1, Math.trunc(months)), 36);
  return asService((sql) => sql.query<MonthRow>(
    `with m as (select generate_series(date_trunc('month', now()) - make_interval(months => $1 - 1), date_trunc('month', now()), interval '1 month') start),
     gmv as (select date_trunc('month', paid_at) start, currency, sum(total_minor)::bigint amt, count(*)::int n from commerce.orders where paid_at is not null group by 1, 2),
     bk as (select date_trunc('month', succeeded_at) start, currency, sum(amount_minor)::bigint amt, count(*)::int n from commerce.payment_intents where purpose = 'booking' and status = 'succeeded' group by 1, 2),
     led as (select date_trunc('month', created_at) start, currency, account, -sum(amount_minor)::bigint amt from commerce.ledger_entries
              where account in ('platform_commission', 'subscription_revenue', 'provider_payable') or (account = 'vendor_payable' and ref_type = 'order') group by 1, 2, 3),
     rf as (select date_trunc('month', updated_at) start, currency, sum(amount_minor)::bigint amt from commerce.refunds where status = 'completed' group by 1, 2),
     po as (select date_trunc('month', updated_at) start, currency, sum(amount_minor)::bigint amt from commerce.payouts where status = 'paid' group by 1, 2),
     ccy as (select currency from gmv union select currency from bk union select currency from led union select currency from rf union select currency from po)
     select to_char(m.start, 'YYYY-MM') as month, c.currency,
            coalesce(g.amt, 0)::bigint gmv, coalesce(g.n, 0) orders, coalesce(b.amt, 0)::bigint booking_payments, coalesce(b.n, 0) bookings,
            coalesce((select amt from led where led.start = m.start and led.currency = c.currency and account = 'platform_commission'), 0)::bigint commission,
            coalesce((select amt from led where led.start = m.start and led.currency = c.currency and account = 'subscription_revenue'), 0)::bigint subscriptions,
            coalesce((select amt from led where led.start = m.start and led.currency = c.currency and account = 'vendor_payable'), 0)::bigint vendor_earnings,
            coalesce((select amt from led where led.start = m.start and led.currency = c.currency and account = 'provider_payable'), 0)::bigint provider_earnings,
            coalesce(r.amt, 0)::bigint refunds, coalesce(p.amt, 0)::bigint payouts
       from m cross join ccy c
       left join gmv g on g.start = m.start and g.currency = c.currency
       left join bk b on b.start = m.start and b.currency = c.currency
       left join rf r on r.start = m.start and r.currency = c.currency
       left join po p on p.start = m.start and p.currency = c.currency
      order by m.start desc, c.currency`, [n]));
}

export async function platformCounts() {
  return asService((sql) => sql.query<{ k: string; n: number }>(
    `select 'customers' k, count(*)::int n from users where status = 'active'
     union all select 'vendors_selling', count(*)::int from vendors v where app.vendor_can_sell(v.id)
     union all select 'products_live', count(*)::int from products p where app.product_visible(p)
     union all select 'providers_listed', count(*)::int from providers p where app.provider_listable(p.id)
     union all select 'services_live', count(*)::int from services s where app.service_visible(s)`));
}

const csvCell = (v: unknown) => {
  const s = v instanceof Date ? v.toISOString() : v == null ? "" : String(v);
  // Neutralise spreadsheet formulas and quote anything with separators.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (head: string[], rows: unknown[][]) => [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const major = (minor: number) => (Number(minor) / 100).toFixed(2);

export const REPORTS = {
  monthly: { title: "Monthly summary", perm: "finance.view" },
  orders: { title: "Paid orders", perm: "finance.view" },
  payouts: { title: "Payouts", perm: "finance.view" },
  refunds: { title: "Refunds", perm: "finance.view" },
} as const;
export type ReportKey = keyof typeof REPORTS;

/** Build a CSV export. Amounts are in major units (e.g. KES 1234.50) with the currency in its own column. */
export async function exportReport(key: ReportKey, from: Date, to: Date): Promise<string> {
  await requirePermission(REPORTS[key].perm);
  if (key === "monthly") {
    const rows = await monthlyReport(36);
    return toCsv(["month", "currency", "gmv", "paid_orders", "booking_payments", "paid_bookings", "commission", "subscriptions", "platform_income", "vendor_earnings", "provider_earnings", "refunds", "payouts"],
      rows.map((r) => [r.month, r.currency, major(r.gmv), r.orders, major(r.booking_payments), r.bookings, major(r.commission), major(r.subscriptions), major(Number(r.commission) + Number(r.subscriptions)), major(r.vendor_earnings), major(r.provider_earnings), major(r.refunds), major(r.payouts)]));
  }
  return asService(async (sql) => {
    if (key === "orders") {
      const rows = await sql.query<{ number: string; paid_at: Date; currency: string; total_minor: number; status: string; parts: number; commission: number }>(
        `select o.number, o.paid_at, o.currency, o.total_minor, o.status, (select count(*)::int from commerce.vendor_orders vo where vo.order_id = o.id) parts,
                (select coalesce(sum(vo.commission_minor), 0)::bigint from commerce.vendor_orders vo where vo.order_id = o.id) commission
           from commerce.orders o where o.paid_at >= $1 and o.paid_at < $2 order by o.paid_at`, [from, to]);
      return toCsv(["order", "paid_at", "currency", "total", "commission", "vendors", "status"], rows.map((r) => [r.number, r.paid_at, r.currency, major(r.total_minor), major(r.commission), r.parts, r.status]));
    }
    if (key === "payouts") {
      const rows = await sql.query<{ number: string; created_at: Date; updated_at: Date; payee: string; kind: string; currency: string; amount_minor: number; status: string }>(
        `select p.number, p.created_at, p.updated_at, coalesce(v.trading_name, pr.display_name) payee, case when p.vendor_id is not null then 'vendor' else 'provider' end kind, p.currency, p.amount_minor, p.status
           from commerce.payouts p left join vendors v on v.id = p.vendor_id left join providers pr on pr.id = p.provider_id
          where p.created_at >= $1 and p.created_at < $2 order by p.created_at`, [from, to]);
      return toCsv(["payout", "created_at", "updated_at", "payee", "payee_type", "currency", "amount", "status"], rows.map((r) => [r.number, r.created_at, r.updated_at, r.payee, r.kind, r.currency, major(r.amount_minor), r.status]));
    }
    const rows = await sql.query<{ number: string; created_at: Date; ref: string; currency: string; amount_minor: number; status: string; reason: string }>(
      `select r.number, r.created_at, coalesce(o.number, b.number) ref, r.currency, r.amount_minor, r.status, r.reason
         from commerce.refunds r left join commerce.orders o on o.id = r.order_id left join commerce.bookings b on b.id = r.booking_id
        where r.created_at >= $1 and r.created_at < $2 order by r.created_at`, [from, to]);
    return toCsv(["refund", "created_at", "order_or_booking", "currency", "amount", "status", "reason"], rows.map((r) => [r.number, r.created_at, r.ref, r.currency, major(r.amount_minor), r.status, r.reason]));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Range analytics for the visual dashboard. Every figure comes from recorded orders, payments and ledger entries;
// nothing is estimated. Buckets are Nairobi calendar days, ISO weeks or months depending on the range length.

export const PRESETS = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", "12m": "Last 12 months", ytd: "This year" } as const;
export type Preset = keyof typeof PRESETS;
export type Grain = "day" | "week" | "month";
const TZ = "Africa/Nairobi";

/** Resolve a preset or custom from/to (inclusive Nairobi dates) into a half-open UTC range and bucket grain. */
export function resolveRange(input: { preset?: string; from?: string; to?: string }, now = new Date()) {
  const day = (d: Date) => new Date(d.getTime() + 3 * 3600e3).toISOString().slice(0, 10); // Nairobi is UTC+3, no DST
  const start = (iso: string) => new Date(`${iso}T00:00:00+03:00`);
  const valid = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(start(s).getTime());
  let fromDay: string, toDay: string, preset: Preset | "custom";
  if (valid(input.from) && valid(input.to) && input.from! <= input.to!) {
    [fromDay, toDay, preset] = [input.from!, input.to!, "custom"];
  } else {
    preset = input.preset && input.preset in PRESETS ? (input.preset as Preset) : "30d";
    toDay = day(now);
    const back = { "7d": 6, "30d": 29, "90d": 89, "12m": 364, ytd: -1 }[preset];
    fromDay = back >= 0 ? day(new Date(now.getTime() - back * 864e5)) : `${toDay.slice(0, 4)}-01-01`;
  }
  const from = start(fromDay);
  const to = new Date(start(toDay).getTime() + 864e5);
  const days = Math.round((to.getTime() - from.getTime()) / 864e5);
  if (days > 3 * 366) throw new Error("Choose a range of three years or less.");
  const grain: Grain = days <= 62 ? "day" : days <= 200 ? "week" : "month";
  return { from, to, fromDay, toDay, days, grain, preset };
}

export interface Bucket { start: string; gmv: number; bookings: number; commission: number; subscriptions: number; refunds: number; orders: number; booked: number; customers: number }
export interface Totals { gmv: number; bookings: number; commission: number; subscriptions: number; vendor: number; provider: number; refunds: number; orders: number; booked: number; customers: number }
export interface Ranked { label: string; amount: number; count: number }

const totalsSql = `
  select coalesce((select sum(total_minor) from commerce.orders where paid_at >= $1 and paid_at < $2 and currency = $3), 0)::bigint gmv,
         coalesce((select count(*) from commerce.orders where paid_at >= $1 and paid_at < $2 and currency = $3), 0)::int orders,
         coalesce((select sum(amount_minor) from commerce.payment_intents where purpose = 'booking' and status = 'succeeded' and succeeded_at >= $1 and succeeded_at < $2 and currency = $3), 0)::bigint bookings,
         coalesce((select count(*) from commerce.payment_intents where purpose = 'booking' and status = 'succeeded' and succeeded_at >= $1 and succeeded_at < $2 and currency = $3), 0)::int booked,
         coalesce((select -sum(amount_minor) from commerce.ledger_entries where account = 'platform_commission' and created_at >= $1 and created_at < $2 and currency = $3), 0)::bigint commission,
         coalesce((select -sum(amount_minor) from commerce.ledger_entries where account = 'subscription_revenue' and created_at >= $1 and created_at < $2 and currency = $3), 0)::bigint subscriptions,
         coalesce((select -sum(amount_minor) from commerce.ledger_entries where account = 'vendor_payable' and ref_type in ('order', 'split') and amount_minor < 0 and created_at >= $1 and created_at < $2 and currency = $3), 0)::bigint vendor,
         coalesce((select -sum(amount_minor) from commerce.ledger_entries where account = 'provider_payable' and amount_minor < 0 and created_at >= $1 and created_at < $2 and currency = $3), 0)::bigint provider,
         coalesce((select sum(amount_minor) from commerce.refunds where status = 'completed' and updated_at >= $1 and updated_at < $2 and currency = $3), 0)::bigint refunds,
         (select count(*) from users where created_at >= $1 and created_at < $2)::int customers`;

export async function rangeAnalytics(r: { from: Date; to: Date; days: number; grain: Grain }, currency?: string) {
  await requirePermission("finance.view");
  return asService(async (sql) => {
    const currencies = (await sql.query<{ currency: string }>(
      `select currency from commerce.orders where paid_at is not null union select currency from commerce.payment_intents where status = 'succeeded'
       union select currency from commerce.ledger_entries order by 1`)).map((c) => c.currency);
    const ccy = currency && currencies.includes(currency) ? currency : currencies.includes("KES") ? "KES" : currencies[0] ?? "KES";
    const prevFrom = new Date(r.from.getTime() - r.days * 864e5);
    const args = [r.from, r.to, ccy];
    const [totals, previous] = await Promise.all([one<Totals>(sql, totalsSql, args), one<Totals>(sql, totalsSql, [prevFrom, r.from, ccy])]);
    const series = await sql.query<Bucket>(
      `with b as (select generate_series(date_trunc($4, $1::timestamptz at time zone '${TZ}'), date_trunc($4, ($2::timestamptz - interval '1 second') at time zone '${TZ}'), ('1 ' || $4)::interval) start),
       k as (select date_trunc($4, ts at time zone '${TZ}') start, kind, amt from (
          select paid_at ts, 'gmv' kind, total_minor amt from commerce.orders where paid_at >= $1 and paid_at < $2 and currency = $3
          union all select paid_at, 'orders', 1 from commerce.orders where paid_at >= $1 and paid_at < $2 and currency = $3
          union all select succeeded_at, 'bookings', amount_minor from commerce.payment_intents where purpose = 'booking' and status = 'succeeded' and succeeded_at >= $1 and succeeded_at < $2 and currency = $3
          union all select succeeded_at, 'booked', 1 from commerce.payment_intents where purpose = 'booking' and status = 'succeeded' and succeeded_at >= $1 and succeeded_at < $2 and currency = $3
          union all select created_at, 'commission', -amount_minor from commerce.ledger_entries where account = 'platform_commission' and created_at >= $1 and created_at < $2 and currency = $3
          union all select created_at, 'subscriptions', -amount_minor from commerce.ledger_entries where account = 'subscription_revenue' and created_at >= $1 and created_at < $2 and currency = $3
          union all select updated_at, 'refunds', amount_minor from commerce.refunds where status = 'completed' and updated_at >= $1 and updated_at < $2 and currency = $3
          union all select created_at, 'customers', 1 from users where created_at >= $1 and created_at < $2) x)
       select to_char(b.start, 'YYYY-MM-DD') start,
              ${["gmv", "bookings", "commission", "subscriptions", "refunds", "orders", "booked", "customers"].map((k) => `coalesce(sum(k.amt) filter (where k.kind = '${k}'), 0)::bigint ${k}`).join(", ")}
         from b left join k on k.start = b.start group by b.start order by b.start`, [...args, r.grain]);
    const [categories, products, serviceCategories, providers, bookingOutcomes] = await Promise.all([
      sql.query<Ranked>(
        `select coalesce(pc.name, c.name) label, sum(i.line_total_minor)::bigint amount, sum(i.quantity)::int count
           from commerce.order_items i join commerce.orders o on o.id = i.order_id join products p on p.id = i.product_id
           join categories c on c.id = p.category_id left join categories pc on pc.id = c.parent_id
          where o.paid_at >= $1 and o.paid_at < $2 and o.currency = $3 group by 1 order by 2 desc limit 8`, args),
      sql.query<Ranked>(
        `select i.product_name label, sum(i.line_total_minor)::bigint amount, sum(i.quantity)::int count
           from commerce.order_items i join commerce.orders o on o.id = i.order_id
          where o.paid_at >= $1 and o.paid_at < $2 and o.currency = $3 group by i.product_id, i.product_name order by 2 desc limit 8`, args),
      sql.query<Ranked>(
        `select sc.name label, sum(pi.amount_minor)::bigint amount, count(*)::int count
           from commerce.payment_intents pi join commerce.bookings b on b.id = pi.purpose_id join services s on s.id = b.service_id join service_categories sc on sc.id = s.category_id
          where pi.purpose = 'booking' and pi.status = 'succeeded' and pi.succeeded_at >= $1 and pi.succeeded_at < $2 and pi.currency = $3 group by 1 order by 2 desc limit 8`, args),
      sql.query<Ranked>(
        `select pr.display_name label, sum(pi.amount_minor)::bigint amount, count(*)::int count
           from commerce.payment_intents pi join commerce.bookings b on b.id = pi.purpose_id join providers pr on pr.id = b.provider_id
          where pi.purpose = 'booking' and pi.status = 'succeeded' and pi.succeeded_at >= $1 and pi.succeeded_at < $2 and pi.currency = $3 group by 1 order by 2 desc limit 8`, args),
      sql.query<{ status: string; n: number }>(
        `select status, count(*)::int n from commerce.bookings where lower(slot) >= $1 and lower(slot) < $2 and currency = $3 and status <> 'held' group by 1 order by 2 desc`, args),
    ]);
    return { currency: ccy, currencies, totals: totals!, previous: previous!, series, categories, products, serviceCategories, providers, bookingOutcomes };
  });
}
