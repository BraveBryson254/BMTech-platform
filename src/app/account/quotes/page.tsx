import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDate } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { myQuoteGroups } from "@/server/quotes/queries";

export const metadata: Metadata = { title: "Quotations", robots: { index: false } };

async function List() {
  const rows = await myQuoteGroups(await requireViewer("/account/quotes"));
  return (
    <Table head={["Request", "What", "Sent", "Vendors", "Quotes", "Status"]} empty="No quotation requests yet."
      rows={rows.map((g) => [<Link key="n" href={`/account/quotes/${g.id}`} className="font-semibold hover:underline">{g.number}</Link>, g.title, fmtDate(g.created_at), g.vendors, g.quotes, <Status key="s" value={g.status} />])} />
  );
}

export default function QuotesPage() {
  return <><PageTitle actions={<Link href="/quotes/new" className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 font-semibold text-accent-ink">New request</Link>}>Quotations</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List /></Suspense></>;
}
