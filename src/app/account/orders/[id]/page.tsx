import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, TextArea } from "@/components/forms/ActionForm";
import { OrderParts, Timeline } from "@/components/orders/OrderParts";
import { fmtDateTime, money } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { orderDetail } from "@/server/orders/queries";
import { acceptItemAction, cancelOrderAction, confirmDeliveryAction, requestRefundAction, retryPaymentAction } from "../../../orders/actions";

export const metadata: Metadata = { title: "Order", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

async function Order({ params }: Props) {
  const { id } = await params;
  const viewer = await requireViewer(`/account/orders/${id}`);
  const d = /^[0-9a-f-]{36}$/i.test(id) ? await orderDetail(viewer, id) : null;
  if (!d || d.order.customer_id !== viewer.id) notFound();
  const { order: o, parts, events } = d;
  const unpaid = o.status === "pending_payment" && o.expires_at > new Date();
  const a = o.shipping_address;
  return (
    <>
      <PageTitle sub={`Placed ${fmtDateTime(o.created_at)}`} actions={<span className="flex items-center gap-3"><Link href={`/account/support?topic=order&ref=${o.number}`} className="text-[0.88rem] text-ink-muted hover:underline">Get help</Link><Status value={o.status} /></span>}>Order {o.number}</PageTitle>
      {unpaid && (
        <Card className="mb-6">
          <p className="font-semibold">Waiting for payment of {money(o.total_minor, o.currency)}</p>
          <p className="mt-1 text-[0.9rem] text-ink-muted">Your items are reserved until {fmtDateTime(o.expires_at)}.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <ActionForm action={retryPaymentAction} submit="Pay now"><input type="hidden" name="orderId" value={o.id} /></ActionForm>
            <ActionForm action={cancelOrderAction} submit="Cancel order" submitVariant="secondary"><input type="hidden" name="orderId" value={o.id} /></ActionForm>
          </div>
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <OrderParts parts={parts} currency={o.currency} actions={(p) => (
          <>
            {p.fulfilment_status === "shipped" && (
              <ActionForm action={confirmDeliveryAction} submit="I’ve received these items"><input type="hidden" name="vendorOrderId" value={p.id} /></ActionForm>
            )}
            {p.fulfilment_status === "delivered" && p.needs_acceptance && (
              <ActionForm action={acceptItemAction} submit="Accept this item">
                <p className="text-[0.88rem] text-ink-muted">Custom-made and quoted items are paid to the seller only after you accept them. Accept once it fits and works as agreed.</p>
                <input type="hidden" name="vendorOrderId" value={p.id} />
              </ActionForm>
            )}
            {o.payment_status !== "unpaid" && !p.refund_status && !p.payout_status && !["cancelled", "awaiting_payment"].includes(p.fulfilment_status) && (
              <details>
                <summary className="cursor-pointer text-[0.92rem] text-ink-muted hover:text-ink">Problem with these items? Request a refund</summary>
                <ActionForm action={requestRefundAction} submit="Request refund" className="mt-3">
                  <input type="hidden" name="vendorOrderId" value={p.id} />
                  <TextArea label="What went wrong?" name="reason" rows={3} required />
                </ActionForm>
              </details>
            )}
          </>
        )} />
        <div className="grid h-fit gap-4">
          <Card>
            <h2 className="font-semibold">Delivery to</h2>
            <p className="mt-2 text-[0.92rem] text-ink-muted">{a.recipient}<br />{a.line1}{a.line2 && <>, {a.line2}</>}<br />{a.city}{a.region && `, ${a.region}`}<br />{a.phone}</p>
          </Card>
          <Card>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-[0.93rem]">
              <dt className="text-ink-muted">Items</dt><dd>{money(o.subtotal_minor, o.currency)}</dd>
              <dt className="text-ink-muted">Delivery</dt><dd>{money(o.delivery_minor, o.currency)}</dd>
              <dt className="font-semibold">Total</dt><dd className="font-semibold">{money(o.total_minor, o.currency)}</dd>
            </dl>
          </Card>
          <Card><h2 className="mb-3 font-semibold">History</h2><Timeline events={events} /></Card>
        </div>
      </div>
    </>
  );
}

export default function OrderPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Order {...props} /></Suspense>;
}
