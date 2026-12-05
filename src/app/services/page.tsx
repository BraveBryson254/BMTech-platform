import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { EmptyState } from "@/components/market/EmptyState";
import { ServiceCard } from "@/components/provider/ServiceCard";
import { getViewer } from "@/server/auth/session";
import { searchServices, serviceCategories } from "@/server/providers/queries";

export const metadata: Metadata = { title: "Book a service", description: "Book physiotherapy, orthotic and prosthetic assessments, rehabilitation, equipment servicing and professional services from verified providers." };
type Props = { searchParams: Promise<{ q?: string; category?: string; mode?: string }> };

async function Results({ searchParams }: Props) {
  const sp = await searchParams;
  const viewer = await getViewer();
  const [cats, items] = await Promise.all([serviceCategories(), searchServices(viewer?.id ?? null, { q: sp.q?.slice(0, 100), category: sp.category, mode: sp.mode })]);
  return (
    <>
      <form className="mb-6 flex flex-wrap gap-2" role="search">
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Search services or providers" aria-label="Search services" className="h-11 min-w-64 flex-1 rounded-full border border-rule bg-surface px-4" />
        <select name="category" defaultValue={sp.category ?? ""} aria-label="Category" className="h-11 rounded-full border border-rule bg-surface px-4">
          <option value="">All categories</option>
          {["healthcare", "professional"].map((g) => <optgroup key={g} label={g === "healthcare" ? "Healthcare" : "Professional"}>{cats.filter((c) => c.group_kind === g).map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}</optgroup>)}
        </select>
        <select name="mode" defaultValue={sp.mode ?? ""} aria-label="Delivery" className="h-11 rounded-full border border-rule bg-surface px-4">
          <option value="">Any delivery</option><option value="in_person">At the practice</option><option value="at_customer">Home visit</option><option value="online">Online</option>
        </select>
        <button className="h-11 rounded-full bg-accent px-6 font-semibold text-accent-ink">Search</button>
      </form>
      {items.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((s) => <ServiceCard key={s.id} s={s} />)}</div>
      ) : (
        <EmptyState title={sp.q || sp.category ? "No services match" : "No services are listed yet"} body="Providers appear here once BMTech has verified them and approved their services." action={{ href: "/join/provider", label: "Offer a service" }} />
      )}
      <p className="mt-8 text-[0.9rem] text-ink-muted">Looking for a person rather than a service? <Link href="/providers" className="underline">Browse providers</Link>.</p>
    </>
  );
}

export default function ServicesPage(props: Props) {
  return (
    <Container className="pb-24 pt-10">
      <h1 className="font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">Book a service</h1>
      <p className="mb-8 mt-2 max-w-2xl text-ink-muted">Every provider is checked by BMTech. Regulated services are shown only while the provider’s licence is current and verified.</p>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Results {...props} /></Suspense>
    </Container>
  );
}
