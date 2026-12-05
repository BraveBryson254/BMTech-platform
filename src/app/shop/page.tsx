import type { Metadata } from "next";
import { Suspense } from "react";
import { Breadcrumbs, Container } from "@/components/design-system";
import { Browse, type RawParams } from "@/components/market/Browse";

export const metadata: Metadata = { title: "Shop all products", description: "Browse orthotics, prosthetics, mobility, rehabilitation and medical equipment from reviewed vendors." };

export default function ShopPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  return (
    <Container className="pb-20 pt-8">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Shop" }]} />
      <h1 className="mb-8 mt-4 font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">All products</h1>
      <Suspense fallback={<p className="text-ink-muted">Loading products…</p>}>
        {searchParams.then((raw) => <Browse raw={raw} base="/shop" />)}
      </Suspense>
    </Container>
  );
}
