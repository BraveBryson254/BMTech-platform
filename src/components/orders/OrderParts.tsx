import Link from "next/link";
import type { ReactNode } from "react";
import { Card, Status } from "@/components/app/Panel";
import { fmtDateTime, money, statusLabel } from "@/lib/format";
import type { OrderEvent, VendorPart } from "@/server/orders/queries";

export function PartItems({ part, currency }: { part: VendorPart; currency: string }) {
  return (
    <ul className="grid gap-2 text-[0.93rem]">
      {part.items.length === 0 && <li className="flex justify-between gap-4"><span>Custom work, as quoted</span><span>{money(part.subtotal_minor, currency)}</span></li>}
      {part.items.map((i) => (
        <li key={i.sku + i.product_name} className="flex justify-between gap-4">
          <span><Link href={`/p/${i.product_slug}`} className="hover:underline">{i.product_name}</Link>{i.variant_name !== "Default" && <span className="text-ink-muted"> · {i.variant_name}</span>}<span className="text-ink-muted"> × {i.quantity}</span></span>
          <span>{money(i.line_total_minor, currency)}</span>
        </li>
      ))}
      <li className="flex justify-between gap-4 text-ink-muted"><span>Delivery</span><span>{money(part.delivery_minor, currency)}</span></li>
    </ul>
  );
}

/** Each seller's part of an order, with its own status and actions. */
export function OrderParts({ parts, currency, actions }: { parts: VendorPart[]; currency: string; actions?: (p: VendorPart) => ReactNode }) {
  return (
    <div className="grid gap-4">
      {parts.map((p) => (
        <Card key={p.id}>
          <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{p.store_name} <span className="font-normal text-ink-muted">· {p.number}</span></h2>
            <span className="flex gap-2"><Status value={p.fulfilment_status} />{p.refund_status && <Status value={`refund_${p.refund_status}`} />}</span>
          </header>
          <PartItems part={p} currency={currency} />
          {(p.carrier || p.tracking_number) && <p className="mt-3 text-[0.88rem] text-ink-muted">Shipped with {p.carrier ?? "courier"}{p.tracking_number && `, tracking ${p.tracking_number}`}</p>}
          {actions && <div className="mt-4 grid gap-3 border-t border-rule pt-4">{actions(p)}</div>}
        </Card>
      ))}
    </div>
  );
}

export function Timeline({ events }: { events: OrderEvent[] }) {
  if (!events.length) return null;
  return (
    <ol className="grid gap-2 border-l border-rule pl-4 text-[0.9rem]">
      {events.map((e, i) => (
        <li key={i}>
          <span className="font-medium">{statusLabel(e.to_status)}</span>
          <span className="text-ink-muted"> · {fmtDateTime(e.created_at)}</span>
          {e.note && <span className="block text-ink-muted">{e.note}</span>}
        </li>
      ))}
    </ol>
  );
}
