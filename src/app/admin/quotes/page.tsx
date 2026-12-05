import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDate } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { adminQuoteGroups } from "@/server/quotes/queries";

export const metadata: Metadata = { title: "Quotations · Admin", robots: { index: false } };

async function List() {
  await requireAdminPage("/admin/quotes", "orders.manage");
  const rows = await adminQuoteGroups();
  return (
    <>
      <p className="mb-4 text-[0.9rem] text-ink-muted">Request metadata only. Measurements and health documents are visible to the customer and the vendors handling the request, not to BMTech staff.</p>
      <Table head={["Request", "What", "Customer", "Sent", "Vendors", "Quotes", "Status"]} empty="No quotation requests yet."
        rows={rows.map((g) => [g.number, <span key="t">{g.title}{g.has_health_data && <span className="block text-[0.78rem] text-ink-muted">Health information attached</span>}</span>, g.email, fmtDate(g.created_at), g.vendors, g.quotes, <Status key="s" value={g.status} />])} />
    </>
  );
}

export default function AdminQuotesPage() {
  return <><PageTitle>Quotations</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List /></Suspense></>;
}
