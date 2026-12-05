import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { EmptyState } from "@/components/market/EmptyState";
import { CartLineRow } from "@/components/orders/CartLineRow";
import { money } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { getCart } from "@/server/orders/cart";
import { summarise } from "@/server/orders/summary";

export const metadata: Metadata = { title: "Your cart", robots: { index: false } };

async function Cart() {
  const viewer = await requireViewer("/cart");
  const s = summarise(await getCart(viewer.id));
  if (!s.groups.length && !s.saved.length) {
    return <EmptyState title="Your cart is empty" body="Browse products from verified sellers, or request a quotation for custom devices." action={{ href: "/shop", label: "Browse the shop" }} />;
  }
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid gap-6">
        {s.groups.map((g) => (
          <section key={g.storeId} className="rounded-[var(--radius-m)] border border-rule bg-surface-raised px-5">
            <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule py-4">
              <h2 className="font-semibold">Sold by <Link href={`/store/${g.storeSlug}`} className="hover:underline">{g.storeName}</Link></h2>
              <p className="text-[0.88rem] text-ink-muted">Delivery {g.delivery ? money(g.delivery, s.currency) : "free"} · ships separately</p>
            </header>
            <ul className="divide-y divide-rule">{g.lines.map((l) => <CartLineRow key={l.item_id} l={l} />)}</ul>
          </section>
        ))}
        {s.saved.length > 0 && (
          <section className="rounded-[var(--radius-m)] border border-rule px-5">
            <h2 className="border-b border-rule py-4 font-semibold">Saved for later</h2>
            <ul className="divide-y divide-rule">{s.saved.map((l) => <CartLineRow key={l.item_id} l={l} />)}</ul>
          </section>
        )}
      </div>
      {s.groups.length > 0 && (
        <aside className="h-fit rounded-[var(--radius-m)] border border-rule bg-surface-raised p-5 lg:sticky lg:top-32">
          <h2 className="font-semibold">Summary</h2>
          <dl className="mt-4 grid grid-cols-[1fr_auto] gap-y-2 text-[0.95rem]">
            <dt className="text-ink-muted">Items ({s.count})</dt><dd>{money(s.subtotal, s.currency)}</dd>
            <dt className="text-ink-muted">Delivery ({s.groups.length} seller{s.groups.length > 1 ? "s" : ""})</dt><dd>{money(s.delivery, s.currency)}</dd>
            <dt className="border-t border-rule pt-3 font-semibold">Total</dt><dd className="border-t border-rule pt-3 font-semibold">{money(s.total, s.currency)}</dd>
          </dl>
          {s.blocked ? (
            <p className="mt-4 text-[0.9rem] text-[#f6c77e]">Fix the items marked above to check out.</p>
          ) : (
            <Link href="/checkout" className="mt-5 flex min-h-12 items-center justify-center rounded-full bg-accent font-semibold text-accent-ink">Check out</Link>
          )}
          <p className="mt-3 text-[0.82rem] text-ink-muted">Prices and stock are checked again when you place the order.</p>
        </aside>
      )}
    </div>
  );
}

export default function CartPage() {
  return (
    <Container className="pb-24 pt-10">
      <h1 className="mb-8 font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">Your cart</h1>
      <Suspense fallback={<p className="text-ink-muted">Loading your cart…</p>}><Cart /></Suspense>
    </Container>
  );
}
