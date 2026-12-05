import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle, Stat, Table } from "@/components/app/Panel";
import { RankedBars, StackedColumns, TrendChart } from "@/components/charts/Charts";
import { money } from "@/lib/format";
import { monthlyReport, PRESETS, rangeAnalytics, REPORTS, resolveRange, type Totals } from "@/server/admin/analytics";
import { requireAdminPage } from "@/server/admin/guard";

export const metadata: Metadata = { title: "Analytics · Admin", robots: { index: false } };
type Params = { preset?: string; from?: string; to?: string; ccy?: string };
type Props = { searchParams: Promise<Params> };

function change(now: number, before: number) {
  if (!before) return now ? "No figure for the previous period" : undefined;
  const pct = Math.round(((now - before) / before) * 100);
  return `${pct > 0 ? "+" : ""}${pct}% on the previous period`;
}

const field = "h-10 rounded-[var(--radius-s)] border border-rule bg-surface px-3";

async function Report({ searchParams }: Props) {
  await requireAdminPage("/admin/analytics", "finance.view");
  const sp = await searchParams;
  let range: ReturnType<typeof resolveRange>;
  let rangeError: string | null = null;
  try {
    range = resolveRange(sp);
  } catch (e) {
    rangeError = (e as Error).message;
    range = resolveRange({});
  }
  const [d, monthly] = await Promise.all([rangeAnalytics(range, sp.ccy), monthlyReport(12)]);
  const c = d.currency;
  const t: Totals = d.totals, p: Totals = d.previous;
  const n = (v: unknown) => Number(v);
  const buckets = d.series.map((b) => b.start);
  const col = (k: keyof (typeof d.series)[number]) => d.series.map((b) => n(b[k]));
  const q = (o: Params) => `/admin/analytics?${new URLSearchParams(Object.entries({ ccy: sp.ccy, ...o }).filter(([, v]) => v) as [string, string][])}`;
  const income = n(t.commission) + n(t.subscriptions);
  const grainWord = { day: "day", week: "week", month: "month" }[range.grain];

  return (
    <>
      <nav aria-label="Date range" className="mb-6 flex flex-wrap items-end gap-3">
        <ul className="flex flex-wrap gap-2">
          {Object.entries(PRESETS).map(([k, label]) => (
            <li key={k}><Link href={q({ preset: k })} aria-current={range.preset === k ? "page" : undefined}
              className="inline-block rounded-full border border-rule px-3 py-1.5 text-[0.88rem] aria-[current=page]:border-accent aria-[current=page]:bg-surface-raised">{label}</Link></li>
          ))}
        </ul>
        <form className="flex flex-wrap items-end gap-2" aria-label="Custom range">
          {sp.ccy && <input type="hidden" name="ccy" value={sp.ccy} />}
          <label className="grid gap-1 text-[0.85rem]">From<input type="date" name="from" defaultValue={range.fromDay} className={field} /></label>
          <label className="grid gap-1 text-[0.85rem]">To<input type="date" name="to" defaultValue={range.toDay} className={field} /></label>
          <button className="h-10 rounded-full border border-rule px-4 text-[0.9rem] hover:border-accent">Apply</button>
        </form>
        {d.currencies.length > 1 && (
          <ul className="flex gap-2" aria-label="Currency">
            {d.currencies.map((x) => <li key={x}><Link href={`/admin/analytics?${new URLSearchParams({ ...(sp as Record<string, string>), ccy: x })}`} aria-current={x === c ? "page" : undefined} className="inline-block rounded-full border border-rule px-3 py-1.5 text-[0.88rem] aria-[current=page]:border-accent">{x}</Link></li>)}
          </ul>
        )}
      </nav>
      {rangeError && <Card className="mb-6"><p className="text-[#f6c77e]">{rangeError} Showing the last 30 days instead.</p></Card>}
      <p className="mb-6 text-[0.9rem] text-ink-muted">{range.fromDay} to {range.toDay} (Nairobi time), {c}, one point per {grainWord}. Figures come from recorded payments and the ledger only.</p>

      <section aria-labelledby="fin" className="mb-10">
        <h2 id="fin" className="mb-3 text-[1.1rem] font-semibold">Money</h2>
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Product sales (GMV)" value={money(n(t.gmv), c)} note={change(n(t.gmv), n(p.gmv))} />
          <Stat label="Booking payments" value={money(n(t.bookings), c)} note={change(n(t.bookings), n(p.bookings))} />
          <Stat label="Platform income" value={money(income, c)} note={`Commission ${money(n(t.commission), c)}, subscriptions ${money(n(t.subscriptions), c)}`} />
          <Stat label="Refunds completed" value={money(n(t.refunds), c)} note={change(n(t.refunds), n(p.refunds))} />
        </div>
        <div className="grid gap-8">
          <Card><TrendChart title="Customer payments" buckets={buckets} grain={range.grain} currency={c}
            series={[{ key: "gmv", label: "Product sales", values: col("gmv") }, { key: "bookings", label: "Booking payments", values: col("bookings") }]} /></Card>
          <Card><StackedColumns title="Platform income" buckets={buckets} grain={range.grain} currency={c}
            series={[{ key: "commission", label: "Commission", values: col("commission") }, { key: "subscriptions", label: "Subscriptions", values: col("subscriptions") }]} /></Card>
        </div>
        <p className="mt-3 text-[0.82rem] text-ink-muted">Owed to sellers in this period: vendors {money(n(t.vendor), c)}, providers {money(n(t.provider), c)}. That is their money, not BMTech revenue. Commission stays at 0 while no rate is active.</p>
      </section>

      <section aria-labelledby="prod" className="mb-10">
        <h2 id="prod" className="mb-3 text-[1.1rem] font-semibold">Products</h2>
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <Stat label="Paid orders" value={n(t.orders).toLocaleString("en-KE")} note={change(n(t.orders), n(p.orders))} />
          <Stat label="Average order" value={n(t.orders) ? money(Math.round(n(t.gmv) / n(t.orders)), c) : "—"} />
          <Stat label="New accounts" value={n(t.customers).toLocaleString("en-KE")} note={change(n(t.customers), n(p.customers))} />
        </div>
        <div className="grid gap-8 xl:grid-cols-2">
          <Card><RankedBars title="Sales by category" rows={d.categories} currency={c} countLabel="units" empty="No paid orders in this period." /></Card>
          <Card><RankedBars title="Best-selling products" rows={d.products} currency={c} countLabel="units" empty="No paid orders in this period." /></Card>
        </div>
      </section>

      <section aria-labelledby="svc" className="mb-10">
        <h2 id="svc" className="mb-3 text-[1.1rem] font-semibold">Services</h2>
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <Stat label="Paid bookings" value={n(t.booked).toLocaleString("en-KE")} note={change(n(t.booked), n(p.booked))} />
          {["completed", "cancelled"].map((s) => {
            const all = d.bookingOutcomes.reduce((a, r) => a + r.n, 0);
            const x = d.bookingOutcomes.find((r) => r.status === s)?.n ?? 0;
            return <Stat key={s} label={s === "completed" ? "Completed appointments" : "Cancelled appointments"} value={x.toLocaleString("en-KE")} note={all ? `${Math.round((x / all) * 100)}% of ${all} scheduled in this period` : undefined} />;
          })}
        </div>
        <div className="grid gap-8 xl:grid-cols-2">
          <Card className="xl:col-span-2"><TrendChart title="Paid bookings" buckets={buckets} grain={range.grain} currency={c} fmt="count" series={[{ key: "booked", label: "Paid bookings", values: col("booked") }]} /></Card>
          <Card><RankedBars title="Booking payments by service category" rows={d.serviceCategories} currency={c} countLabel="bookings" empty="No paid bookings in this period." /></Card>
          <Card><RankedBars title="Providers by booking payments" rows={d.providers} currency={c} countLabel="bookings" empty="No paid bookings in this period." /></Card>
        </div>
      </section>

      <Card className="mb-8">
        <h2 className="font-semibold">Download CSV</h2>
        <form action="/api/admin/reports/orders" method="get" className="mt-3 flex flex-wrap items-end gap-3" id="csv">
          <label className="grid gap-1 text-[0.9rem]">From<input type="date" name="from" defaultValue={range.fromDay} className={field} /></label>
          <label className="grid gap-1 text-[0.9rem]">To<input type="date" name="to" defaultValue={range.toDay} className={field} /></label>
          {Object.entries(REPORTS).map(([k, r]) => (
            <button key={k} formAction={`/api/admin/reports/${k}`} className="h-10 rounded-full border border-rule px-4 text-[0.9rem] hover:border-accent">{r.title}</button>
          ))}
        </form>
        <p className="mt-3 text-[0.82rem] text-ink-muted">Amounts are in major units with the currency in its own column. The monthly summary ignores the dates and covers 36 months.</p>
      </Card>

      <details>
        <summary className="cursor-pointer font-semibold">Monthly summary, last 12 months ({c})</summary>
        <div className="mt-3">
          <Table head={["Month", "GMV", "Orders", "Bookings paid", "Platform income", "Vendor earnings", "Provider earnings", "Refunds", "Payouts"]} empty="No payments recorded yet."
            rows={monthly.filter((r) => r.currency === c).map((r) => [r.month, money(r.gmv, c), r.orders, `${money(r.booking_payments, c)} (${r.bookings})`,
              money(Number(r.commission) + Number(r.subscriptions), c), money(r.vendor_earnings, c), money(r.provider_earnings, c), money(r.refunds, c), money(r.payouts, c)])} />
        </div>
      </details>
    </>
  );
}

export default function AnalyticsPage(props: Props) {
  return <><PageTitle>Analytics</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Report {...props} /></Suspense></>;
}
