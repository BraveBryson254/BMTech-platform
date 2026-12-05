import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Container } from "@/components/design-system";
import { CategoryArt } from "@/components/market/CategoryArt";
import { EmptyState } from "@/components/market/EmptyState";
import { ProductGrid } from "@/components/market/ProductCard";
import { SectionHeading } from "@/components/market/SectionHeading";
import { imageUrl } from "@/lib/format";
import { getViewer } from "@/server/auth/session";
import { asUser } from "@/server/db";
import { categoryTree, productCards } from "@/server/catalogue/queries";

export const metadata: Metadata = {
  title: { absolute: "BMTech Marketplace — orthotics, prosthetics, mobility and medical equipment in Kenya" },
};

const HERO_CATEGORIES = ["prosthetics", "orthotics", "mobility-assistive", "medical-equipment"];

const PROMISES = [
  { title: "One cart, many sellers", body: "Buy from several approved vendors and pay once, with M-Pesa or card." },
  { title: "Quotations for custom fits", body: "Ask one or more vendors to price a custom device and compare offers." },
  { title: "Bookings with verified professionals", body: "Licence status is checked by BMTech and shown with its expiry date." },
  { title: "Real vendor storefronts", body: "Every seller is reviewed before listing and keeps an active subscription." },
];

async function CategoryTiles() {
  const viewer = await getViewer();
  const tree = await categoryTree(viewer?.id ?? null);
  const roots = HERO_CATEGORIES.map((slug) => tree.find((c) => c.slug === slug)).filter((c) => !!c);
  const others = tree.filter((c) => !HERO_CATEGORIES.includes(c.slug));
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {roots.map((c) => (
          <li key={c.id}>
            <Link href={`/c/${c.slug}`} className="group flex h-full flex-col overflow-hidden rounded-[var(--radius-m)] border border-rule bg-surface-raised focus-visible:outline-offset-4">
              <span className="relative grid aspect-[4/3] place-items-center bg-[#f4f5f8] text-[#3a2fa8]">
                {c.image_file_id ? (
                  <img src={imageUrl(c.image_file_id, 640)!} alt="" className="size-full object-cover" />
                ) : (
                  <CategoryArt slug={c.slug} className="h-[72%] w-auto transition-transform duration-500 group-hover:-translate-y-1" />
                )}
              </span>
              <span className="flex items-center justify-between gap-2 px-4 py-3.5">
                <span className="text-[1rem] font-semibold leading-tight">{c.name}</span>
                <span className="text-[0.8rem] text-ink-muted">{c.children.length} types</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {others.map((c) => (
            <li key={c.id}>
              <Link href={`/c/${c.slug}`} className="inline-flex min-h-10 items-center rounded-full border border-rule px-4 text-[0.9rem] hover:border-accent">
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

async function Banners() {
  const viewer = await getViewer();
  const banners = await asUser(viewer?.id ?? null, (sql) =>
    sql.query<{ id: string; title: string; subtitle: string | null; link: string; image_file_id: string | null }>(
      `select id, title, subtitle, link, image_file_id from banners
        where is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()) order by sort limit 3`,
    ),
  );
  if (!banners.length) return null;
  return (
    <Container className="py-6">
      <ul className="grid gap-4 md:grid-cols-3">
        {banners.map((b) => (
          <li key={b.id}>
            <Link href={b.link} className="relative block aspect-[16/6] overflow-hidden rounded-[var(--radius-m)] border border-rule bg-surface-raised md:aspect-[16/9]">
              {b.image_file_id && <img src={imageUrl(b.image_file_id, 1200)!} alt="" className="absolute inset-0 size-full object-cover opacity-70" />}
              <span className="relative flex h-full flex-col justify-end p-5">
                <span className="text-[1.1rem] font-semibold">{b.title}</span>
                {b.subtitle && <span className="text-[0.9rem] text-ink-muted">{b.subtitle}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Container>
  );
}

async function Shelf({ kind, title, href }: { kind: "featured" | "offers" | "new" | "trending" | "recent"; title: string; href?: string }) {
  const viewer = await getViewer();
  const items = await productCards(viewer?.id ?? null, kind, 8);
  if (!items.length) return null;
  return (
    <section className="py-8">
      <Container>
        <SectionHeading title={title} href={href} />
        <ProductGrid items={items} />
      </Container>
    </section>
  );
}

async function CatalogueOrEmpty() {
  const viewer = await getViewer();
  const any = await productCards(viewer?.id ?? null, "new", 1);
  if (any.length) return null;
  return (
    <Container className="py-10">
      <EmptyState
        title="The first listings are on their way"
        body="Vendors are being reviewed and their products approved. Meanwhile you can request a quotation and BMTech will route it to suitable suppliers."
        action={{ href: "/quotes/new", label: "Request a quotation" }}
      />
    </Container>
  );
}

const shelfFallback = <div className="h-24" aria-hidden="true" />;

export default function HomePage() {
  return (
    <>
      <section aria-labelledby="home-title" className="relative isolate overflow-hidden border-b border-rule">
        <div aria-hidden="true" className="pointer-events-none absolute -top-48 right-[-10%] -z-10 h-[560px] w-[760px] rounded-full opacity-40 blur-[100px] [background:radial-gradient(closest-side,color-mix(in_srgb,var(--bm-violet)_60%,transparent),transparent)]" />
        <Container className="grid gap-8 pb-12 pt-10 lg:pb-16 lg:pt-14">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:gap-12">
            <h1 id="home-title" className="font-display text-[length:var(--text-step-4)] font-semibold leading-[1.02] tracking-[-0.03em]">
              Orthotics, prosthetics and mobility equipment, from people who fit them.
            </h1>
            <p className="max-w-[34rem] text-[length:var(--text-step-0)] text-ink-muted lg:pb-2">
              Buy from reviewed vendors, request quotations for custom devices and book licensed rehabilitation professionals across Kenya.
            </p>
          </div>
          <Suspense fallback={<div className="h-64 rounded-[var(--radius-m)] bg-surface-raised" aria-hidden="true" />}>
            <CategoryTiles />
          </Suspense>
        </Container>
      </section>

      <Suspense fallback={null}><Banners /></Suspense>
      <Suspense fallback={null}><CatalogueOrEmpty /></Suspense>
      <Suspense fallback={shelfFallback}><Shelf kind="featured" title="Featured" href="/shop?sort=popular" /></Suspense>
      <Suspense fallback={shelfFallback}><Shelf kind="offers" title="On offer" href="/shop?offers=1" /></Suspense>
      <Suspense fallback={shelfFallback}><Shelf kind="new" title="New arrivals" href="/shop?sort=newest" /></Suspense>
      <Suspense fallback={null}><Shelf kind="recent" title="Recently viewed" /></Suspense>

      <section aria-labelledby="how-title" className="border-t border-rule py-14">
        <Container>
          <h2 id="how-title" className="sr-only">How BMTech works</h2>
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {PROMISES.map((p) => (
              <li key={p.title} className="border-l-2 border-accent pl-4">
                <h3 className="text-[1.02rem] font-semibold">{p.title}</h3>
                <p className="mt-1.5 text-[0.93rem] text-ink-muted">{p.body}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <section className="pb-16">
        <Container className="grid gap-4 md:grid-cols-2">
          <Link href="/sell" className="group rounded-[var(--radius-m)] border border-rule bg-surface-raised p-7 hover:border-accent">
            <h2 className="font-display text-[length:var(--text-step-1)] font-semibold">Sell on BMTech</h2>
            <p className="mt-2 max-w-md text-ink-muted">Open a storefront for your products. Individuals and registered businesses can apply.</p>
            <span className="mt-5 inline-block font-semibold text-accent group-hover:underline">Apply as a vendor</span>
          </Link>
          <Link href="/join/provider" className="group rounded-[var(--radius-m)] border border-rule bg-surface-raised p-7 hover:border-accent">
            <h2 className="font-display text-[length:var(--text-step-1)] font-semibold">Offer professional services</h2>
            <p className="mt-2 max-w-md text-ink-muted">Clinicians, technicians and clinics: list your services and take bookings after verification.</p>
            <span className="mt-5 inline-block font-semibold text-accent group-hover:underline">Join as a provider</span>
          </Link>
        </Container>
      </section>
    </>
  );
}
