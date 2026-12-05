import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { ActionForm } from "@/components/forms/ActionForm";
import { AddressFields } from "@/components/orders/AddressFields";
import { money } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { asUser, one } from "@/server/db";
import { getCart } from "@/server/orders/cart";
import { summarise } from "@/server/orders/summary";
import { placeOrderAction } from "../orders/actions";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

async function Checkout() {
  const viewer = await requireViewer("/checkout");
  const s = summarise(await getCart(viewer.id));
  if (!s.groups.length || s.blocked) redirect("/cart");
  const addr = await asUser(viewer.id, (sql) =>
    one<{ recipient: string; phone: string; line1: string; line2: string | null; city: string; region: string | null }>(
      sql, "select recipient, phone, line1, line2, city, region from addresses where user_id = $1 order by is_default desc, created_at desc limit 1", [viewer.id]));
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <ActionForm action={placeOrderAction} submit={`Pay ${money(s.total, s.currency)}`}>
        <h2 className="font-semibold">Delivery details</h2>
        <AddressFields a={addr} name={viewer.fullName} />
        <p className="text-[0.88rem] text-ink-muted">
          You’ll pay on Paystack’s secure page (M-Pesa or card). Your items are reserved while you pay; the order is confirmed only after Paystack confirms the payment.
        </p>
      </ActionForm>
      <aside className="h-fit rounded-[var(--radius-m)] border border-rule bg-surface-raised p-5">
        <h2 className="font-semibold">Your order</h2>
        <ul className="mt-4 grid gap-4 text-[0.92rem]">
          {s.groups.map((g) => (
            <li key={g.storeId}>
              <p className="font-medium">{g.storeName}</p>
              <ul className="mt-1 grid gap-1 text-ink-muted">
                {g.lines.map((l) => <li key={l.item_id} className="flex justify-between gap-3"><span>{l.quantity} × {l.product_name}</span><span>{money((l.price_minor ?? 0) * l.quantity, l.currency)}</span></li>)}
                <li className="flex justify-between gap-3"><span>Delivery</span><span>{money(g.delivery, s.currency)}</span></li>
              </ul>
            </li>
          ))}
        </ul>
        <p className="mt-4 flex justify-between border-t border-rule pt-3 font-semibold"><span>Total</span><span>{money(s.total, s.currency)}</span></p>
      </aside>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Container className="pb-24 pt-10">
      <h1 className="mb-8 font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">Checkout</h1>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Checkout /></Suspense>
    </Container>
  );
}
