import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { EmptyState } from "@/components/market/EmptyState";
import { getViewer } from "@/server/auth/session";
import { providerDirectory } from "@/server/providers/queries";

export const metadata: Metadata = { title: "Providers", description: "Verified orthotists, prosthetists, physiotherapists, technicians and professionals on BMTech." };
type Props = { searchParams: Promise<{ q?: string }> };

async function Directory({ searchParams }: Props) {
  const { q } = await searchParams;
  const viewer = await getViewer();
  const rows = await providerDirectory(viewer?.id ?? null, q?.slice(0, 80));
  return (
    <>
      <form role="search" className="mb-6 flex gap-2">
        <input name="q" defaultValue={q ?? ""} placeholder="Name or town" aria-label="Search providers" className="h-11 min-w-64 flex-1 rounded-full border border-rule bg-surface px-4" />
        <button className="h-11 rounded-full bg-accent px-6 font-semibold text-accent-ink">Search</button>
      </form>
      {rows.length ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((p) => (
            <li key={p.id}><Link href={`/providers/${p.slug}`} className="grid gap-1 rounded-[var(--radius-m)] border border-rule bg-surface-raised p-5 hover:border-accent">
              <span className="font-semibold">{p.display_name}</span>
              <span className="text-[0.9rem] text-ink-muted">{p.professional_title ?? ""}{p.professional_title && p.city ? " · " : ""}{p.city}</span>
              <span className="text-[0.85rem] text-ink-muted">{p.services === 1 ? "1 service" : `${p.services} services`}</span>
            </Link></li>
          ))}
        </ul>
      ) : <EmptyState title={q ? "No providers match" : "No verified providers yet"} body="Providers are listed once BMTech has checked their identity and, where needed, their licence." action={{ href: "/join/provider", label: "Join as a provider" }} />}
    </>
  );
}

export default function ProvidersPage(props: Props) {
  return (
    <Container className="pb-24 pt-10">
      <h1 className="font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">Providers</h1>
      <p className="mb-8 mt-2 max-w-2xl text-ink-muted">Only verified providers are listed. A provider whose licence lapses is hidden until the renewal is verified.</p>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Directory {...props} /></Suspense>
    </Container>
  );
}
