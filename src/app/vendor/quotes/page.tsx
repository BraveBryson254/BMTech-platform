import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDate, money } from "@/lib/format";
import { vendorQuoteRequests } from "@/server/quotes/queries";
import { requireVendorPage } from "@/server/vendors/guard";

export const metadata: Metadata = { title: "Quotation requests · Vendor", robots: { index: false } };

async function List() {
  const { vendor } = await requireVendorPage("/vendor/quotes", { approved: true });
  const rows = await vendorQuoteRequests(vendor.id);
  return (
    <Table head={["Request", "What", "Received", "Your quote", "Status"]} empty="No quotation requests yet."
      rows={rows.map((r) => [
        <Link key="n" href={`/vendor/quotes/${r.id}`} className="font-semibold hover:underline">{r.number}</Link>,
        <span key="t">{r.title}{r.has_health_data && <span className="block text-[0.78rem] text-ink-muted">Includes health information</span>}</span>,
        fmtDate(r.created_at), r.latest_minor != null ? money(r.latest_minor, r.currency!) : "—", <Status key="s" value={r.status} />,
      ])} />
  );
}

export default function VendorQuotesPage() {
  return <><PageTitle>Quotation requests</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List /></Suspense></>;
}
