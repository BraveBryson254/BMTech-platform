import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { Browse, type RawParams } from "@/components/market/Browse";
import { imageUrl } from "@/lib/format";
import { getViewer } from "@/server/auth/session";
import { asUser, one } from "@/server/db";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<RawParams> };

/** A store is public only while its vendor is entitled to sell. */
async function loadStore(viewerId: string | null, slug: string) {
  return asUser(viewerId, (sql) =>
    one<{ name: string; description: string; logo_file_id: string | null; cover_file_id: string | null; return_policy: string | null; shipping_policy: string | null; vendor_id: string }>(
      sql, "select s.name, s.description, s.logo_file_id, s.cover_file_id, s.return_policy, s.shipping_policy, s.vendor_id from stores s where s.slug = $1 and app.vendor_can_sell(s.vendor_id)", [slug]));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = await loadStore(null, (await params).slug);
  return s ? { title: s.name, description: s.description.slice(0, 160) } : {};
}

async function Store({ params, searchParams }: Props) {
  const { slug } = await params;
  const viewer = await getViewer();
  const s = await loadStore(viewer?.id ?? null, slug);
  if (!s) notFound();
  return (
    <>
      <div className="relative mb-8 overflow-hidden rounded-[var(--radius-m)] border border-rule bg-surface-raised">
        {s.cover_file_id && <img src={imageUrl(s.cover_file_id, 1200)!} alt="" className="h-40 w-full object-cover sm:h-56" />}
        <div className="flex flex-wrap items-center gap-4 p-5">
          {s.logo_file_id && <img src={imageUrl(s.logo_file_id, 320)!} alt="" className="size-16 rounded-[var(--radius-s)] bg-white object-contain" />}
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-[length:var(--text-step-2)] font-semibold">{s.name}</h1>
            <p className="mt-1 line-clamp-3 max-w-3xl text-ink-muted">{s.description}</p>
          </div>
        </div>
        {(s.shipping_policy || s.return_policy) && (
          <details className="border-t border-rule px-5 py-3 text-[0.92rem]"><summary className="cursor-pointer font-semibold">Delivery and returns</summary>
            {s.shipping_policy && <p className="mt-2 whitespace-pre-line text-ink-muted">{s.shipping_policy}</p>}
            {s.return_policy && <p className="mt-2 whitespace-pre-line text-ink-muted">{s.return_policy}</p>}
          </details>
        )}
      </div>
      <Browse raw={await searchParams} base={`/store/${slug}`} store={slug} />
    </>
  );
}

export default function StorePage(props: Props) {
  return <Container className="pb-20 pt-8"><Suspense fallback={<p className="text-ink-muted">Loading store…</p>}><Store {...props} /></Suspense></Container>;
}
