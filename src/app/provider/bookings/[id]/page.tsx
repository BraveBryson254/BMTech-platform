import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, TextArea } from "@/components/forms/ActionForm";
import { Timeline } from "@/components/orders/OrderParts";
import { ReschedulePanel } from "@/components/bookings/BookingPanels";
import { fmtDateTime, money } from "@/lib/format";
import { MODE_LABELS } from "@/server/providers/services";
import { bookingEvents, providerBooking, requireProviderPage } from "@/server/providers/queries";
import { providerBookingMoveAction } from "../../actions";

export const metadata: Metadata = { title: "Booking · Provider", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

function Move({ id, move, label, children, variant }: { id: string; move: string; label: string; children?: React.ReactNode; variant?: "secondary" }) {
  return <ActionForm action={providerBookingMoveAction} submit={label} submitVariant={variant}><input type="hidden" name="bookingId" value={id} /><input type="hidden" name="move" value={move} />{children}</ActionForm>;
}

async function Booking({ params }: Props) {
  const { id } = await params;
  const { provider } = await requireProviderPage(`/provider/bookings/${id}`);
  const b = /^[0-9a-f-]{36}$/i.test(id) ? await providerBooking(provider.id, id) : null;
  if (!b) notFound();
  const events = await bookingEvents(id);
  const started = b.starts <= new Date();
  return (
    <>
      <PageTitle sub={`${b.service} · ${fmtDateTime(b.starts)}`} actions={<Status value={b.status} />}>Booking {b.number}</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid h-fit gap-4">
          <Card>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[0.95rem]">
              <dt className="text-ink-muted">Customer</dt><dd>{b.customer_name}{b.customer_phone && <span className="block text-ink-muted">{b.customer_phone} · {b.customer_email}</span>}</dd>
              <dt className="text-ink-muted">Where</dt><dd>{MODE_LABELS[b.delivery_mode as keyof typeof MODE_LABELS] ?? b.delivery_mode}</dd>
              <dt className="text-ink-muted">Price</dt><dd>{money(b.price_minor, b.currency)} <Status value={b.payment_status} /></dd>
              {b.notes && <><dt className="text-ink-muted">Notes</dt><dd className="whitespace-pre-line">{b.notes}</dd></>}
              {b.cancelled_reason && <><dt className="text-ink-muted">Cancelled</dt><dd>{b.cancelled_reason}</dd></>}
            </dl>
          </Card>
          <Card>
            {b.status === "pending_confirmation" && <Move id={b.id} move="confirm" label="Confirm booking" />}
            {b.status === "confirmed" && (started
              ? <div className="flex flex-wrap gap-3"><Move id={b.id} move="complete" label="Mark completed" /><Move id={b.id} move="no_show" label="Customer didn’t attend" variant="secondary" /></div>
              : <p className="text-ink-muted">Confirmed. You can mark it completed once the appointment starts.</p>)}
            {["pending_confirmation", "confirmed"].includes(b.status) && !started && (
              <details className="mt-4">
                <summary className="cursor-pointer text-[0.9rem] text-ink-muted hover:text-ink">Can’t make it?</summary>
                <div className="mt-3"><Move id={b.id} move="decline" label="Cancel and refund the customer" variant="secondary"><TextArea label="Reason (shown to the customer)" name="note" rows={2} required /></Move></div>
              </details>
            )}
            {["completed", "no_show", "cancelled", "refunded"].includes(b.status) && <p className="text-ink-muted">Nothing to do.</p>}
          </Card>
          <ReschedulePanel bookingId={b.id} side="provider" />
        </div>
        <Card><h2 className="mb-3 font-semibold">History</h2><Timeline events={events} /></Card>
      </div>
    </>
  );
}

export default function ProviderBookingPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Booking {...props} /></Suspense>;
}
