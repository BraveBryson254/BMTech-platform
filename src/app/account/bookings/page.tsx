import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDateTime, money } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { customerBookings } from "@/server/providers/queries";

export const metadata: Metadata = { title: "My bookings", robots: { index: false } };

async function List() {
  const rows = await customerBookings(await requireViewer("/account/bookings"));
  return (
    <Table head={["Booking", "When", "Service", "Provider", "Price", "Status"]} empty="No bookings yet. Find a service under Services."
      rows={rows.map((b) => [<Link key="n" href={`/account/bookings/${b.id}`} className="font-semibold hover:underline">{b.number}</Link>, fmtDateTime(b.starts), b.service, b.provider_name, money(b.price_minor, b.currency), <Status key="s" value={b.status === "held" ? "awaiting_payment" : b.status} />])} />
  );
}

export default function BookingsPage() {
  return <><PageTitle>Bookings</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List /></Suspense></>;
}
