import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDate, money } from "@/lib/format";
import { LABELS, type Fulfilment } from "@/server/orders/fulfilment";
import { vendorOrders } from "@/server/orders/queries";
import { requireVendorPage } from "@/server/vendors/guard";

export const metadata: Metadata = { title: "Orders · Vendor", robots: { index: false } };
type Props = { searchParams: Promise<{ status?: string }> };
const FILTERS: Fulfilment[] = ["pending", "processing", "ready_for_dispatch", "shipped", "delivered", "cancelled"];

async function Orders({ searchParams }: Props) {
  const { vendor } = await requireVendorPage("/vendor/orders", { approved: true });
  const raw = (await searchParams).status;
  const status = FILTERS.includes(raw as Fulfilment) ? raw : undefined;
  const rows = await vendorOrders(vendor.id, status);
  return (
    <>
      <nav aria-label="Filter orders" className="mb-4 flex flex-wrap gap-2 text-[0.88rem]">
        {[undefined, ...FILTERS].map((f) => (
          <Link key={f ?? "all"} href={f ? `/vendor/orders?status=${f}` : "/vendor/orders"} aria-current={f === status ? "page" : undefined}
            className="rounded-full border border-rule px-3 py-1.5 hover:border-accent aria-[current=page]:border-accent aria-[current=page]:text-ink">{f ? LABELS[f] : "All"}</Link>
        ))}
      </nav>
      <Table head={["Order", "Date", "Deliver to", "Items", "Your earnings", "Status"]} empty={status ? "No orders with this status." : "No orders yet. Paid orders appear here."}
        rows={rows.map((o) => [
          <Link key="n" href={`/vendor/orders/${o.id}`} className="font-semibold hover:underline">{o.number}</Link>,
          fmtDate(o.created_at), `${o.recipient}, ${o.city}`, o.items, money(o.vendor_net_minor, o.currency), <Status key="s" value={o.fulfilment_status} />,
        ])} />
    </>
  );
}

export default function VendorOrdersPage(props: Props) {
  return <><PageTitle>Orders</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Orders {...props} /></Suspense></>;
}
