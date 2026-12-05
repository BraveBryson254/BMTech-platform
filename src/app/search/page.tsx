import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { ProductGrid } from "@/components/market/ProductCard";
import { ServiceCard } from "@/components/provider/ServiceCard";
import { getViewer } from "@/server/auth/session";
import { searchProducts } from "@/server/catalogue/queries";
import { providerDirectory, searchServices } from "@/server/providers/queries";

export const metadata: Metadata = { title: "Search", robots: { index: false } };
type Props = { searchParams: Promise<{ q?: string }> };

async function Results({ searchParams }: Props) {
  const q = (await searchParams).q?.trim().slice(0, 100) ?? "";
  if (!q) return <p className="text-ink-muted">Type what you’re looking for: a product, a service or a provider’s name.</p>;
  const viewer = await getViewer();
  const id = viewer?.id ?? null;
  const [products, services, providers] = await Promise.all([searchProducts(id, { q, pageSize: 8 }), searchServices(id, { q, limit: 6 }), providerDirectory(id, q)]);
  const nothing = !products.total && !services.length && !providers.length;
  const enc = encodeURIComponent(q);
  return nothing ? (
    <p className="text-ink-muted">Nothing matches “{q}”. Try fewer words, or <Link href={`/quotes/new`} className="underline">ask vendors for a quotation</Link>.</p>
  ) : (
    <div className="grid gap-12">
      {products.total > 0 && (
        <section>
          <div className="mb-4 flex items-baseline justify-between"><h2 className="text-[1.2rem] font-semibold">Products <span className="font-normal text-ink-muted">({products.total})</span></h2>
            {products.total > products.items.length && <Link href={`/shop?q=${enc}`} className="text-[0.92rem] underline">See all products</Link>}</div>
          <ProductGrid items={products.items} />
        </section>
      )}
      {services.length > 0 && (
        <section>
          <div className="mb-4 flex items-baseline justify-between"><h2 className="text-[1.2rem] font-semibold">Services</h2><Link href={`/services?q=${enc}`} className="text-[0.92rem] underline">See all services</Link></div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{services.map((s) => <ServiceCard key={s.id} s={s} />)}</div>
        </section>
      )}
      {providers.length > 0 && (
        <section>
          <h2 className="mb-4 text-[1.2rem] font-semibold">Providers</h2>
          <ul className="grid gap-2 sm:grid-cols-2">{providers.slice(0, 10).map((p) => <li key={p.id}><Link href={`/providers/${p.slug}`} className="hover:underline">{p.display_name}</Link> <span className="text-ink-muted">{p.city}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

async function Heading({ searchParams }: Props) {
  const q = (await searchParams).q?.trim().slice(0, 100);
  return <h1 className="mb-8 font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">{q ? `Results for “${q}”` : "Search"}</h1>;
}

export default function SearchPage(props: Props) {
  return (
    <Container className="pb-24 pt-10">
      <Suspense fallback={<h1 className="mb-8 font-display text-[length:var(--text-step-3)] font-semibold">Search</h1>}><Heading {...props} /></Suspense>
      <Suspense fallback={<p className="text-ink-muted">Searching…</p>}><Results {...props} /></Suspense>
    </Container>
  );
}
