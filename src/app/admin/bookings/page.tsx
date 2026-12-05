import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDateTime, money } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";

export const metadata: Metadata = { title: "Bookings · Admin", robots: { index: false } };
type Props = { searchParams: Promise<{ q?: string; status?: string }> };
const FILTERS = [["", "All"], ["pending_confirmation", "To confirm"], ["confirmed", "Confirmed"], ["completed", "Completed"], ["cancelled", "Cancelled"], ["refunded", "Refunded"]];

async function List({ searchParams }: Props) {
  await requireAdminPage("/admin/bookings", "orders.manage");
  const { q, status } = await searchParams;
  const rows = await asService((sql) => sql.query<{ id: string; number: string; status: string; payment_status: string; starts: Date; price_minor: number; currency: string; service: string; provider: string; provider_id: string; customer: string; refund_status: string | null; payout_status: string | null }>(
    `select b.id, b.number, b.status, b.payment_status, lower(b.slot) starts, b.price_minor, b.currency, s.name service, p.display_name provider, p.id provider_id, u.full_name customer,
            (select r.status from commerce.refunds r where r.booking_id = b.id order by r.created_at desc limit 1) refund_status,
            (select po.status from commerce.payouts po where po.id = b.payout_id) payout_status
       from commerce.bookings b join services s on s.id = b.service_id join providers p on p.id = b.provider_id join users u on u.id = b.customer_id
      where b.status not in ('held', 'expired') and ($1::text is null or b.number ilike '%' || $1 || '%' or p.display_name ilike '%' || $1 || '%')
        and ($2::text is null or b.status = $2) order by lower(b.slot) desc limit 200`, [q?.trim() || null, status || null]));
  return (
    <>
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Filter">
        {FILTERS.map(([v, l]) => <Link key={v} href={v ? `/admin/bookings?status=${v}` : "/admin/bookings"} aria-current={(status ?? "") === v ? "page" : undefined} className="rounded-full border border-rule px-3 py-1 text-[0.88rem] aria-[current=page]:border-accent aria-[current=page]:bg-surface">{l}</Link>)}
      </nav>
      <form role="search" className="mb-4 flex gap-2"><input name="q" defaultValue={q ?? ""} placeholder="Booking number or provider" aria-label="Search bookings" className="h-10 flex-1 rounded-full border border-rule bg-surface px-4" /><button className="h-10 rounded-full border border-rule px-5">Search</button></form>
      <Table head={["Booking", "When", "Service", "Provider", "Customer", "Price", "Status", "Money"]} empty="No bookings."
        rows={rows.map((b) => [b.number, fmtDateTime(b.starts), b.service, <Link key="p" href={`/admin/providers/${b.provider_id}`} className="hover:underline">{b.provider}</Link>, b.customer, money(b.price_minor, b.currency), <Status key="s" value={b.status} />,
          <span key="m" className="text-[0.85rem]"><Status value={b.payment_status} />{b.refund_status && <> refund <Status value={b.refund_status} /></>}{b.payout_status && <> payout <Status value={b.payout_status} /></>}</span>])} />
      <p className="mt-4 text-[0.85rem] text-ink-muted">Late-cancellation refunds appear under Finance → Refunds for a decision.</p>
    </>
  );
}

export default function AdminBookingsPage(props: Props) {
  return <><PageTitle>Bookings</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List {...props} /></Suspense></>;
}
