import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDateTime, money } from "@/lib/format";
import { providerBookings, requireProviderPage } from "@/server/providers/queries";

export const metadata: Metadata = { title: "Bookings · Provider", robots: { index: false } };

async function List() {
  const { provider } = await requireProviderPage("/provider/bookings");
  const rows = await providerBookings(provider.id);
  return (
    <Table head={["Booking", "When", "Service", "Customer", "Price", "Status"]} empty="No bookings yet."
      rows={rows.map((b) => [<Link key="n" href={`/provider/bookings/${b.id}`} className="font-semibold hover:underline">{b.number}</Link>, fmtDateTime(b.starts), b.service, b.customer_name, money(b.price_minor, b.currency), <Status key="s" value={b.status} />])} />
  );
}

export default function ProviderBookingsPage() {
  return <><PageTitle>Bookings</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List /></Suspense></>;
}
