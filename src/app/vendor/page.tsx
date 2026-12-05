import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle, Stat, Status } from "@/components/app/Panel";
import { VendorBanner } from "@/components/vendor/SubscriptionBanner";
import { fmtDate } from "@/lib/format";
import { asService } from "@/server/db";
import { requireVendorPage } from "@/server/vendors/guard";

export const metadata: Metadata = { title: "Vendor dashboard", robots: { index: false } };

async function Overview() {
  const { vendor: v } = await requireVendorPage("/vendor");
  const [c] = await asService((sql) =>
    sql.query<{ live: number; pending: number; drafts: number; low: number; open_orders: number; open_quotes: number }>(
      `select count(*) filter (where approval_status = 'approved' and publication_status = 'published')::int live,
              count(*) filter (where approval_status = 'pending')::int pending,
              count(*) filter (where approval_status in ('draft', 'changes_requested', 'rejected'))::int drafts,
              (select count(*)::int from product_variants pv join products p2 on p2.id = pv.product_id
                where p2.vendor_id = $1 and pv.track_stock and pv.is_active and pv.stock <= 2 and p2.publication_status = 'published') low,
              (select count(*)::int from commerce.vendor_orders vo where vo.vendor_id = $1 and vo.fulfilment_status in ('paid', 'processing', 'ready_for_dispatch')) open_orders,
              (select count(*)::int from commerce.quote_requests qr where qr.vendor_id = $1 and qr.status in ('submitted', 'clarification_requested')) open_quotes
         from products where vendor_id = $1 and publication_status <> 'archived'`,
      [v.id],
    ),
  );
  return (
    <>
      <PageTitle sub={<span className="flex items-center gap-2">{v.trading_name} <Status value={v.status} /></span>}
        actions={v.store_slug && v.can_sell && <Link href={`/store/${v.store_slug}`} className="inline-flex min-h-11 items-center rounded-full border border-rule px-5 font-semibold hover:border-accent">View store</Link>}>
        Vendor dashboard
      </PageTitle>
      <VendorBanner v={v} />
      {v.status === "approved" && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Link href="/vendor/orders"><Stat label="Orders to fulfil" value={c.open_orders} /></Link>
            <Link href="/vendor/quotes"><Stat label="Quotation requests to answer" value={c.open_quotes} /></Link>
            <Link href="/vendor/products"><Stat label="Live products" value={c.live} note={`${c.pending} awaiting approval · ${c.drafts} drafts`} /></Link>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <Card>
              <h2 className="font-semibold">Subscription</h2>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-[0.93rem]">
                {v.subscription_exempt ? "Not required for this store." : <>{v.sub_status && <Status value={v.sub_status} />} {v.current_period_end && `Paid until ${fmtDate(v.current_period_end)}`}</>}
              </p>
              <Link href="/vendor/subscription" className="mt-3 inline-block font-semibold text-accent hover:underline">Manage subscription</Link>
            </Card>
            <Card>
              <h2 className="font-semibold">Stock</h2>
              <p className="mt-2 text-[0.93rem] text-ink-muted">{c.low ? `${c.low} live options have 2 or fewer in stock.` : "No live options are running low."}</p>
              <Link href="/vendor/products/new" className="mt-3 inline-block font-semibold text-accent hover:underline">Add a product</Link>
            </Card>
          </div>
        </>
      )}
    </>
  );
}

export default function VendorHome() {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Overview /></Suspense>;
}
