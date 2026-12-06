import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Breadcrumbs, Container } from "@/components/design-system";
import { Browse, type RawParams } from "@/components/market/Browse";
import { CategoryArt } from "@/components/market/CategoryArt";
import { CategoryCard } from "@/components/market/CategoryCard";
import { imageUrl } from "@/lib/format";
import { categoryBySlug } from "@/server/catalogue/queries";
import { VideoCard, VideoGrid } from "@/components/media/VideoCard";
import { videoProps } from "@/components/media/videoProps";
import { videosForCategory } from "@/server/media/videos";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<RawParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await categoryBySlug(null, (await params).slug);
  return data ? { title: data.category.name, description: data.category.description ?? undefined } : {};
}

async function CategoryView({ params, searchParams }: Props) {
  const { slug } = await params;
  const data = await categoryBySlug(null, slug);
  if (!data) notFound();
  const { category, ancestors, attributes, children, related, photo } = data;
  const department = ancestors[0] ?? category;
  const quoteHref = `/quotes/new?category=${encodeURIComponent(category.slug)}`;

  const empty = (
    <div className="grid gap-10">
      <div className="grid gap-5 rounded-[var(--radius-m)] border border-rule bg-surface-raised p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-8">
        <div>
          <h2 className="text-[1.15rem] font-semibold">Nothing listed in {category.name.toLowerCase()} yet</h2>
          <p className="mt-2 max-w-xl text-[0.95rem] text-ink-muted">
            {category.is_healthcare
              ? "Vendors' listings appear here once they are reviewed. Many of these devices are made to measure, so a quotation is often the quickest way to a price: describe what you need and vendors who make it will reply."
              : "Vendors' listings appear here once they are reviewed. You can request a quotation now and vendors will reply with a price."}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href={quoteHref} className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 font-semibold text-accent-ink">Request a quotation</Link>
          <Link href={ancestors.length ? `/c/${department.slug}` : "/shop"} className="inline-flex min-h-11 items-center rounded-full border border-rule px-5 font-semibold hover:border-accent">
            {ancestors.length ? `All ${department.name.toLowerCase()}` : "Shop all"}
          </Link>
        </div>
      </div>
      {related.length > 0 && (
        <section aria-labelledby="related-title">
          <h2 id="related-title" className="mb-4 text-[1.05rem] font-semibold">{ancestors.length ? `More in ${department.name.toLowerCase()}` : "Other departments"}</h2>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {related.map((c) => (
              <li key={c.id}>
                <CategoryCard slug={c.slug} name={c.name} fileId={c.image_file_id} artSlug={ancestors.length ? department.slug : c.slug} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );

  return (
    <>
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Shop", href: "/shop" }, ...ancestors.map((a) => ({ label: a.name, href: `/c/${a.slug}` })), { label: category.name }]} />
      <header className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] lg:items-center lg:gap-12">
        <div>
          <h1 className="font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">{category.name}</h1>
          {category.description && <p className="mt-2 max-w-2xl text-ink-muted">{category.description}</p>}
          {category.is_healthcare && (
            <p className="mt-3 max-w-2xl text-[0.9rem] text-ink-muted">
              Many of these devices need assessment and fitting by a qualified professional. Listings say when fitting is required.
            </p>
          )}
        </div>
        <figure className="overflow-hidden rounded-[var(--radius-m)] border border-rule bg-surface-raised">
          <div className="geo-tile grid aspect-[16/10] place-items-center">
            {photo ? (
              <img src={imageUrl(photo.fileId, 1200)!} srcSet={`${imageUrl(photo.fileId, 640)} 640w, ${imageUrl(photo.fileId, 1200)} 1200w`}
                sizes="(min-width:1024px) 45vw, 100vw" alt="" className="size-full object-cover" />
            ) : (
              <CategoryArt slug={department.slug} className="h-[70%] w-auto" />
            )}
          </div>
          {photo?.credit && <figcaption className="px-3 py-1.5 text-[0.75rem] text-ink-muted">{photo.credit}</figcaption>}
        </figure>
      </header>
      {children.length > 0 && (
        <section aria-labelledby="types-title" className="mt-10">
          <h2 id="types-title" className="mb-4 text-[1.05rem] font-semibold">Types of {category.name.toLowerCase()}</h2>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {children.map((c) => (
              <li key={c.id}><CategoryCard slug={c.slug} name={c.name} fileId={c.image_file_id} artSlug={department.slug} /></li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-10">
        <Browse raw={await searchParams} base={`/c/${slug}`} category={slug} attributes={attributes} empty={empty} />
      </div>
      <Suspense fallback={null}><CategoryVideos categoryId={category.id} name={category.name} /></Suspense>
    </>
  );
}

async function CategoryVideos({ categoryId, name }: { categoryId: string; name: string }) {
  const videos = await videosForCategory(categoryId);
  if (videos.length === 0) return null;
  return (
    <section aria-labelledby="videos-title" className="mt-14 grid gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="videos-title" className="text-[1.05rem] font-semibold">Videos about {name.toLowerCase()}</h2>
        <Link href="/knowledge#videos" className="text-[0.9rem] font-semibold underline underline-offset-4 hover:text-accent">All videos and guides</Link>
      </div>
      <VideoGrid>{videos.map((v) => { const { key, ...p } = videoProps(v); return <VideoCard key={key} {...p} />; })}</VideoGrid>
    </section>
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
