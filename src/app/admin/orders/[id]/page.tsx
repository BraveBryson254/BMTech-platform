import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm } from "@/components/forms/ActionForm";
import { OrderParts, Timeline } from "@/components/orders/OrderParts";
import { fmtDateTime, money } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { orderDetail } from "@/server/orders/queries";
import { confirmDeliveryAction } from "../../../orders/actions";

export const metadata: Metadata = { title: "Order · Admin", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

async function AdminOrder({ params }: Props) {
  const { id } = await params;
  const viewer = await requireAdminPage(`/admin/orders/${id}`, "orders.manage");
  const d = /^[0-9a-f-]{36}$/i.test(id) ? await orderDetail(viewer, id) : null;
  if (!d) notFound();
  const { order: o, parts, events } = d;
  const a = o.shipping_address;
  return (
    <>
      <PageTitle sub={`Placed ${fmtDateTime(o.created_at)} · ${o.email}`} actions={<><Status value={o.status} /><Status value={o.payment_status} /></>}>Order {o.number}</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <OrderParts parts={parts} currency={o.currency} actions={(p) => (
          <>
            <p className="text-[0.88rem] text-ink-muted">Vendor earns {money(p.vendor_net_minor, o.currency)} · commission {money(p.commission_minor, o.currency)}{p.payout_status && ` · payout ${p.payout_status.replace(/_/g, " ")}`}</p>
            {p.fulfilment_status === "shipped" && (
              <ActionForm action={confirmDeliveryAction} submit="Confirm delivery on the customer’s behalf" submitVariant="secondary"><input type="hidden" name="vendorOrderId" value={p.id} /></ActionForm>
            )}
          </>
        )} />
        <div className="grid h-fit gap-4">
          <Card><h2 className="font-semibold">Delivery to</h2><p className="mt-2 text-[0.92rem] text-ink-muted">{a.recipient}<br />{a.line1}{a.line2 && <>, {a.line2}</>}<br />{a.city}{a.region && `, ${a.region}`}<br />{a.phone}</p></Card>
          <Card><p className="font-semibold">Total {money(o.total_minor, o.currency)}</p>{o.paid_at && <p className="text-[0.88rem] text-ink-muted">Paid {fmtDateTime(o.paid_at)}</p>}</Card>
          <Card><h2 className="mb-3 font-semibold">History</h2><Timeline events={events} /></Card>
        </div>
      </div>
    </>
  );
}

export default function AdminOrderPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><AdminOrder {...props} /></Suspense>;
}
