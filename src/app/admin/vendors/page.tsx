import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDate } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";

export const metadata: Metadata = { title: "Vendors · Admin", robots: { index: false } };
const FILTERS = ["pending_review", "changes_requested", "approved", "suspended", "rejected"] as const;
type Props = { searchParams: Promise<{ status?: string }> };

async function List({ searchParams }: Props) {
  await requireAdminPage("/admin/vendors", "vendors.review");
  const status = (await searchParams).status;
  const filter = FILTERS.includes(status as never) ? status : null;
  const rows = await asService((sql) => sql.query<{ id: string; trading_name: string; seller_type: string; status: string; created_at: Date; sub_status: string | null; can_sell: boolean; products: number }>(
    `select v.id, v.trading_name, v.seller_type, v.status, v.created_at, s.status sub_status, app.vendor_can_sell(v.id) can_sell,
            (select count(*)::int from products p where p.vendor_id = v.id and p.publication_status = 'published') products
       from vendors v left join commerce.subscriptions s on s.vendor_id = v.id
      where ($1::text is null or v.status = $1) order by (v.status = 'pending_review') desc, v.created_at desc limit 200`, [filter]));
  return (
    <>
      <nav aria-label="Filter" className="mb-4 flex flex-wrap gap-2 text-[0.88rem]">
        <Link href="/admin/vendors" className={`rounded-full border px-3 py-1 ${!filter ? "border-accent" : "border-rule"}`}>All</Link>
        {FILTERS.map((f) => <Link key={f} href={`/admin/vendors?status=${f}`} className={`rounded-full border px-3 py-1 ${filter === f ? "border-accent" : "border-rule"}`}>{f.replace(/_/g, " ")}</Link>)}
      </nav>
      <Table head={["Vendor", "Type", "Applied", "Status", "Subscription", "Live products"]} empty="No vendors here."
        rows={rows.map((v) => [<Link key="n" href={`/admin/vendors/${v.id}`} className="font-semibold hover:underline">{v.trading_name}</Link>, v.seller_type, fmtDate(v.created_at),
          <Status key="s" value={v.status} />, v.sub_status ? <span key="u" className="flex items-center gap-1"><Status value={v.sub_status} />{v.can_sell ? "" : " · hidden"}</span> : "—", v.products])} />
    </>
  );
}

export default function VendorsAdmin(props: Props) {
  return <><PageTitle>Vendors</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List {...props} /></Suspense></>;
}
