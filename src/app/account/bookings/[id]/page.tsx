import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, TextArea } from "@/components/forms/ActionForm";
import { Timeline } from "@/components/orders/OrderParts";
import { fmtDateTime, money } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { MODE_LABELS } from "@/server/providers/services";
import { bookingEvents, customerBooking } from "@/server/providers/queries";
import { cancelBookingAction, retryBookingAction } from "../../../provider/actions";
import { ReschedulePanel, ReviewPanel } from "@/components/bookings/BookingPanels";

export const metadata: Metadata = { title: "Booking", robots: { index: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ payment?: string }> };

async function Booking({ params, searchParams }: Props) {
  const { id } = await params;
  const viewer = await requireViewer(`/account/bookings/${id}`);
  const b = /^[0-9a-f-]{36}$/i.test(id) ? await customerBooking(viewer, id) : null;
  if (!b) notFound();
  const [events, sp] = await Promise.all([bookingEvents(id), searchParams]);
  const holding = b.status === "held" && b.hold_expires_at && b.hold_expires_at > new Date();
  const cancellable = ["held", "pending_confirmation", "confirmed"].includes(b.status) && b.starts > new Date();
  return (
    <>
      <PageTitle sub={`${b.service} with ${b.provider_name}`} actions={<span className="flex items-center gap-3"><Link href={`/account/support?topic=booking&ref=${b.number}`} className="text-[0.88rem] text-ink-muted hover:underline">Get help</Link><Status value={b.status === "held" ? "awaiting_payment" : b.status} /></span>}>Booking {b.number}</PageTitle>
      {sp.payment && b.payment_status !== "paid" && b.status === "held" && <p role="status" className="mb-6 rounded-[var(--radius-s)] border border-rule px-4 py-3">We haven’t received confirmation of your payment yet. This page updates once the payment provider confirms it.</p>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid h-fit gap-4">
          <Card>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[0.95rem]">
              <dt className="text-ink-muted">When</dt><dd>{fmtDateTime(b.starts)} (Nairobi time)</dd>
              <dt className="text-ink-muted">Where</dt><dd>{MODE_LABELS[b.delivery_mode as keyof typeof MODE_LABELS] ?? b.delivery_mode}</dd>
              <dt className="text-ink-muted">Price</dt><dd>{money(b.price_minor, b.currency)} <Status value={b.payment_status} /></dd>
              {b.refund_status && <><dt className="text-ink-muted">Refund</dt><dd><Status value={b.refund_status} /></dd></>}
              {b.cancelled_reason && <><dt className="text-ink-muted">Cancelled</dt><dd>{b.cancelled_reason}</dd></>}
            </dl>
            <p className="mt-4"><Link href={`/services/${b.service_slug}`} className="text-[0.9rem] underline">View service</Link></p>
          </Card>
          {holding && (
            <Card>
              <p>Your time is held until {fmtDateTime(b.hold_expires_at!)}. Pay to send the booking to the provider.</p>
              <ActionForm action={retryBookingAction} submit={`Pay ${money(b.price_minor, b.currency)}`} className="mt-4"><input type="hidden" name="bookingId" value={b.id} /></ActionForm>
            </Card>
          )}
          <ReschedulePanel bookingId={b.id} side="customer" />
          <ReviewPanel bookingId={b.id} customerId={viewer.id} />
          {cancellable && (
            <Card>
              <h2 className="font-semibold">Cancel booking</h2>
              <p className="mt-1 text-[0.9rem] text-ink-muted">More than 24 hours before the appointment you get a full refund automatically. Later cancellations are reviewed by BMTech.</p>
              <ActionForm action={cancelBookingAction} submit="Cancel booking" submitVariant="secondary" className="mt-4">
                <input type="hidden" name="bookingId" value={b.id} />
                <TextArea label="Reason" name="reason" rows={2} required />
              </ActionForm>
            </Card>
          )}
        </div>
        <Card><h2 className="mb-3 font-semibold">History</h2><Timeline events={events} /></Card>
      </div>
    </>
  );
}

export default function BookingPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Booking {...props} /></Suspense>;
}
