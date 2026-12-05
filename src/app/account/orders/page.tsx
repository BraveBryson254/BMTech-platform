import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDate, money } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { myOrders } from "@/server/orders/queries";

export const metadata: Metadata = { title: "Orders", robots: { index: false } };

async function Orders() {
  const orders = await myOrders(await requireViewer("/account/orders"));
  return (
    <Table head={["Order", "Placed", "Items", "Total", "Status"]} empty="You haven’t placed an order yet."
      rows={orders.map((o) => [
        <Link key="n" href={`/account/orders/${o.id}`} className="font-semibold hover:underline">{o.number}</Link>,
        fmtDate(o.created_at), o.items, money(o.total_minor, o.currency), <Status key="s" value={o.status} />,
      ])} />
  );
}

export default function OrdersPage() {
  return <><PageTitle>Orders</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Orders /></Suspense></>;
}
