import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDateTime, money } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";

export const metadata: Metadata = { title: "Orders · Admin", robots: { index: false } };
type Props = { searchParams: Promise<{ q?: string; status?: string }> };
const STATUSES = ["pending_payment", "paid", "processing", "shipped", "delivered", "cancelled", "refunded", "expired"];

async function Orders({ searchParams }: Props) {
  await requireAdminPage("/admin/orders", "orders.manage");
  const sp = await searchParams;
  const q = sp.q?.trim().slice(0, 80) || null;
  const status = STATUSES.includes(sp.status ?? "") ? sp.status! : null;
  const rows = await asService((sql) =>
    sql.query<{ id: string; number: string; email: string; status: string; total_minor: number; currency: string; created_at: Date; sellers: number }>(
      `select o.id, o.number, o.email, o.status, o.total_minor, o.currency, o.created_at, (select count(*)::int from commerce.vendor_orders where order_id = o.id) sellers
         from commerce.orders o where ($1::text is null or o.number ilike '%' || $1 || '%' or o.email ilike '%' || $1 || '%') and ($2::text is null or o.status = $2)
        order by o.created_at desc limit 200`, [q, status]));
  return (
    <>
      <form className="mb-4 flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={q ?? ""} placeholder="Order number or email" aria-label="Search orders" className="h-11 min-w-64 rounded-full border border-rule bg-surface px-4" />
        <select name="status" defaultValue={status ?? ""} aria-label="Status" className="h-11 rounded-full border border-rule bg-surface px-4">
          <option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
        </select>
        <button className="h-11 rounded-full border border-rule px-5 hover:border-accent">Filter</button>
      </form>
      <Table head={["Order", "Placed", "Customer", "Sellers", "Total", "Status"]} empty="No orders match."
        rows={rows.map((o) => [<Link key="n" href={`/admin/orders/${o.id}`} className="font-semibold hover:underline">{o.number}</Link>, fmtDateTime(o.created_at), o.email, o.sellers, money(o.total_minor, o.currency), <Status key="s" value={o.status} />])} />
    </>
  );
}

export default function AdminOrdersPage(props: Props) {
  return <><PageTitle>Orders</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Orders {...props} /></Suspense></>;
}
