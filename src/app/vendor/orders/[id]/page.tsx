import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, Input, TextArea } from "@/components/forms/ActionForm";
import { PartItems, Timeline } from "@/components/orders/OrderParts";
import { fmtDateTime, money } from "@/lib/format";
import { vendorOrderDetail } from "@/server/orders/queries";
import { requireVendorPage } from "@/server/vendors/guard";
import { vendorOrderAction } from "../../../orders/actions";

export const metadata: Metadata = { title: "Order · Vendor", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

function Move({ id, to, label, children, variant }: { id: string; to: string; label: string; children?: React.ReactNode; variant?: "secondary" }) {
  return (
    <ActionForm action={vendorOrderAction} submit={label} submitVariant={variant}>
      <input type="hidden" name="vendorOrderId" value={id} /><input type="hidden" name="to" value={to} />
      {children}
    </ActionForm>
  );
}

async function VendorOrder({ params }: Props) {
  const { id } = await params;
  const { vendor } = await requireVendorPage(`/vendor/orders/${id}`, { approved: true });
  const d = /^[0-9a-f-]{36}$/i.test(id) ? await vendorOrderDetail(vendor.id, id) : null;
  if (!d) notFound();
  const { part: p, events } = d;
  const a = p.shipping_address;
  const s = p.fulfilment_status;
  return (
    <>
      <PageTitle sub={`Placed ${fmtDateTime(p.created_at)}`} actions={<><Status value={s} />{p.refund_status && <Status value={`refund_${p.refund_status}`} />}</>}>Order {p.number}</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid h-fit gap-4">
          <Card><h2 className="mb-3 font-semibold">Items to send</h2><PartItems part={p} currency={p.currency} /></Card>
          <Card>
            <h2 className="mb-3 font-semibold">Next step</h2>
            {s === "pending" && <div className="flex flex-wrap gap-3"><Move id={p.id} to="processing" label="Accept and start preparing" /></div>}
            {s === "processing" && (
              <div className="grid gap-4">
                <Move id={p.id} to="ready_for_dispatch" label="Mark ready for dispatch" variant="secondary" />
                <Move id={p.id} to="shipped" label="Mark shipped">
                  <div className="grid gap-4 sm:grid-cols-2"><Input label="Courier" name="carrier" optional /><Input label="Tracking number" name="trackingNumber" optional /></div>
                </Move>
              </div>
            )}
            {s === "ready_for_dispatch" && (
              <Move id={p.id} to="shipped" label="Mark shipped">
                <div className="grid gap-4 sm:grid-cols-2"><Input label="Courier" name="carrier" optional /><Input label="Tracking number" name="trackingNumber" optional /></div>
              </Move>
            )}
            {s === "shipped" && <p className="text-ink-muted">Waiting for the customer to confirm delivery. Your earnings become payable after delivery and the hold period.</p>}
            {s === "delivered" && <p className="text-ink-muted">Delivered {fmtDateTime(p.delivered_at)}. {p.payout_status ? `Payout: ${p.payout_status.replace(/_/g, " ")}.` : "Included in a payout after the hold period."}</p>}
            {s === "cancelled" && <p className="text-ink-muted">Cancelled. The customer has been refunded for this part.</p>}
            {(s === "pending" || s === "processing") && (
              <details className="mt-5">
                <summary className="cursor-pointer text-[0.92rem] text-ink-muted hover:text-ink">Can’t fulfil this order?</summary>
                <div className="mt-3"><Move id={p.id} to="cancelled" label="Cancel and refund the customer" variant="secondary"><TextArea label="Reason (shown to the customer)" name="note" rows={2} required /></Move></div>
              </details>
            )}
          </Card>
        </div>
        <div className="grid h-fit gap-4">
          <Card>
            <h2 className="font-semibold">Deliver to</h2>
            <p className="mt-2 text-[0.92rem] text-ink-muted">{a.recipient}<br />{a.line1}{a.line2 && <>, {a.line2}</>}<br />{a.city}{a.region && `, ${a.region}`}<br />{a.phone}</p>
          </Card>
          <Card>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-[0.93rem]">
              <dt className="text-ink-muted">Items</dt><dd>{money(p.subtotal_minor, p.currency)}</dd>
              <dt className="text-ink-muted">Delivery</dt><dd>{money(p.delivery_minor, p.currency)}</dd>
              <dt className="text-ink-muted">BMTech commission</dt><dd>−{money(p.commission_minor, p.currency)}</dd>
              <dt className="font-semibold">Your earnings</dt><dd className="font-semibold">{money(p.vendor_net_minor, p.currency)}</dd>
            </dl>
          </Card>
          <Card><h2 className="mb-3 font-semibold">History</h2><Timeline events={events} /></Card>
        </div>
      </div>
    </>
  );
}

export default function VendorOrderPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><VendorOrder {...props} /></Suspense>;
}
