import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Breadcrumbs, Container } from "@/components/design-system";
import { Browse, type RawParams } from "@/components/market/Browse";
import { categoryBySlug } from "@/server/catalogue/queries";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<RawParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await categoryBySlug(null, (await params).slug);
  return data ? { title: data.category.name, description: data.category.description ?? undefined } : {};
}

async function CategoryView({ params, searchParams }: Props) {
  const { slug } = await params;
  const data = await categoryBySlug(null, slug);
  if (!data) notFound();
  const { category, ancestors, attributes, children } = data;
  return (
    <>
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Shop", href: "/shop" }, ...ancestors.map((a) => ({ label: a.name, href: `/c/${a.slug}` })), { label: category.name }]} />
      <h1 className="mt-4 font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">{category.name}</h1>
      {category.description && <p className="mt-2 max-w-2xl text-ink-muted">{category.description}</p>}
      {category.is_healthcare && (
        <p className="mt-3 max-w-2xl text-[0.9rem] text-ink-muted">
          Many of these devices need assessment and fitting by a qualified professional. Listings say when fitting is required.
        </p>
      )}
      {children.length > 0 && (
        <ul className="mt-6 flex flex-wrap gap-2">
          {children.map((c) => (
            <li key={c.id}><Link href={`/c/${c.slug}`} className="inline-flex min-h-10 items-center rounded-full border border-rule px-4 text-[0.9rem] hover:border-accent">{c.name}</Link></li>
          ))}
        </ul>
      )}
      <div className="mt-8">
        <Browse raw={await searchParams} base={`/c/${slug}`} category={slug} attributes={attributes} />
      </div>
    </>
  );
}

export default function CategoryPage(props: Props) {
  return (
    <Container className="pb-20 pt-8">
      <Suspense fallback={<p className="text-ink-muted">Loading category…</p>}>
        <CategoryView {...props} />
      </Suspense>
    </Container>
  );
}
