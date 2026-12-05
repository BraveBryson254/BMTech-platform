import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Stat, Status, Table } from "@/components/app/Panel";
import { fmtDate, money } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";

export const metadata: Metadata = { title: "Subscriptions · Admin", robots: { index: false } };

type Row = { kind: "vendor" | "provider"; subject_id: string; name: string; status: string; current_period_end: Date | null; grace_until: Date | null; renewal_method: string; cancel_at_period_end: boolean; last_paid: Date | null };

/** Subscription revenue is reported here and in analytics only, never mixed into commission. */
async function Report({ searchParams }: { searchParams: Promise<{ kind?: string; status?: string }> }) {
  await requireAdminPage("/admin/subscriptions", "finance.view");
  const { kind, status } = await searchParams;
  const { rows, mrr, month, failed, cancellations } = await asService(async (sql) => ({
    rows: await sql.query<Row>(
      `select case when s.vendor_id is not null then 'vendor' else 'provider' end kind, coalesce(s.vendor_id, s.provider_id) subject_id,
              coalesce(v.trading_name, p.display_name) name, s.status, s.current_period_end, s.grace_until, s.renewal_method, s.cancel_at_period_end,
              (select max(paid_at) from commerce.subscription_invoices i where i.subscription_id = s.id) last_paid
         from commerce.subscriptions s left join vendors v on v.id = s.vendor_id left join providers p on p.id = s.provider_id
        order by s.status, s.current_period_end nulls first`),
    // Monthly recurring revenue: what running subscriptions pay per month, at the rate on their latest paid invoice.
    mrr: await sql.query<{ currency: string; amount: number; kind: string }>(
      `select i.currency, case when s.vendor_id is not null then 'vendor' else 'provider' end kind, sum(i.amount_minor / greatest(pl.interval_months, 1))::bigint amount
         from commerce.subscriptions s join commerce.subscription_plans pl on pl.id = s.plan_id
         join lateral (select amount_minor, currency from commerce.subscription_invoices where subscription_id = s.id and status = 'paid' order by paid_at desc limit 1) i on true
        where s.status in ('active', 'grace_period') and not s.cancel_at_period_end group by 1, 2`),
    month: await sql.query<{ currency: string; amount: number }>(
      "select currency, sum(amount_minor)::bigint amount from commerce.subscription_invoices where status = 'paid' and paid_at >= date_trunc('month', now()) group by currency"),
    failed: (await sql.query<{ n: number }>(
      `select count(*)::int n from commerce.payment_intents where purpose = 'subscription' and status = 'failed' and created_at >= now() - interval '30 days'`))[0].n,
    cancellations: (await sql.query<{ n: number }>(
      "select count(*)::int n from commerce.subscription_events where to_status = 'cancelled' and created_at >= now() - interval '30 days'"))[0].n,
  }));
  const count = (k: string | null, ...s: string[]) => rows.filter((r) => (!k || r.kind === k) && s.includes(r.status)).length;
  const sum = (list: { currency: string; amount: number }[]) => list.length ? Object.entries(list.reduce<Record<string, number>>((a, r) => ({ ...a, [r.currency]: (a[r.currency] ?? 0) + Number(r.amount) }), {})).map(([c, a]) => money(a, c)).join(" + ") : money(0, "KES");
  const shown = rows.filter((r) => (!kind || r.kind === kind) && (!status || r.status === status));
  const filter = (k?: string, s?: string, label?: string) => (
    <Link href={`/admin/subscriptions?${new URLSearchParams({ ...(k && { kind: k }), ...(s && { status: s }) })}`} aria-current={kind === k && status === s ? "page" : undefined}
      className="rounded-full border border-rule px-3 py-1.5 text-[0.88rem] aria-[current=page]:border-accent">{label}</Link>
  );
  return (
    <>
      <div className="mb-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Active" value={count(null, "active")} />
        <Stat label="In grace" value={count(null, "grace_period")} />
        <Stat label="Suspended / expired" value={count(null, "suspended", "expired")} />
        <Stat label="Never paid" value={count(null, "pending_payment")} />
        <Stat label="Failed renewals (30 days)" value={failed} />
        <Stat label="Cancellations (30 days)" value={cancellations} />
      </div>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Monthly recurring revenue" value={sum(mrr)} note="Running subscriptions, at their last charged amount" />
        <Stat label="Vendors MRR" value={sum(mrr.filter((m) => m.kind === "vendor"))} note={`${count("vendor", "active", "grace_period")} paying`} />
        <Stat label="Providers MRR" value={sum(mrr.filter((m) => m.kind === "provider"))} note={`${count("provider", "active", "grace_period")} paying`} />
        <Stat label="Collected this month" value={sum(month)} note="Confirmed payments only" />
      </div>
      <nav aria-label="Filter" className="mb-4 flex flex-wrap gap-2">
        {filter(undefined, undefined, "All")}{filter("vendor", undefined, "Vendors")}{filter("provider", undefined, "Providers")}
        {filter(undefined, "grace_period", "In grace")}{filter(undefined, "suspended", "Suspended")}{filter(undefined, "cancelled", "Cancelled")}
      </nav>
      <Table head={["Account", "Type", "Status", "Paid until", "Grace until", "Renewal", "Last paid"]} empty="No subscriptions match."
        rows={shown.map((r) => [
          <Link key="v" href={`/admin/${r.kind === "vendor" ? "vendors" : "providers"}/${r.subject_id}`} className="hover:underline">{r.name}</Link>,
          r.kind === "vendor" ? "Vendor" : "Provider",
          <span key="s"><Status value={r.status} />{r.cancel_at_period_end && <span className="block text-[0.78rem] text-ink-muted">Ends at period end</span>}</span>,
          fmtDate(r.current_period_end), fmtDate(r.grace_until), r.renewal_method === "card_auto" ? "Card (auto)" : "Prompt", fmtDate(r.last_paid)])} />
    </>
  );
}

export default function SubscriptionsAdmin(props: { searchParams: Promise<{ kind?: string; status?: string }> }) {
  return <><PageTitle>Subscriptions</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Report {...props} /></Suspense></>;
}
