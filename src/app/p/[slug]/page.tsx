import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";
import { Badge, Breadcrumbs, Container } from "@/components/design-system";
import { AddToCart } from "@/components/market/AddToCart";
import { ProductGrid } from "@/components/market/ProductCard";
import { SectionHeading } from "@/components/market/SectionHeading";
import { fmtDate, imageUrl, money } from "@/lib/format";
import { getViewer } from "@/server/auth/session";
import { productBySlug, relatedProducts } from "@/server/catalogue/queries";
import { asService } from "@/server/db";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await productBySlug(null, (await params).slug);
  return data ? { title: data.product.name, description: data.product.short_description } : {};
}

function recordView(productId: string, userId: string | null) {
  after(() =>
    asService(async (sql) => {
      await sql.query("update products set view_count = view_count + 1 where id = $1", [productId]);
      if (userId) {
        await sql.query(
          `insert into recently_viewed (user_id, product_id) values ($1, $2)
           on conflict (user_id, product_id) do update set viewed_at = now()`,
          [userId, productId],
        );
      }
    }).catch((err) => console.error("recordView", err)),
  );
}

async function ProductView({ params }: Props) {
  const { slug } = await params;
  const viewer = await getViewer();
  const data = await productBySlug(viewer?.id ?? null, slug);
  if (!data) notFound();
  const { product: p, variants, images, attributes, reviews, lineage } = data;
  const live = p.approval_status === "approved" && p.publication_status === "published";
  if (live) recordView(p.id, viewer?.id ?? null);
  const quoteHref = p.selling_mode !== "fixed" ? `/quotes/new?product=${p.id}` : null;
  const priced = p.selling_mode !== "quote" && variants.some((v) => v.price_minor != null);
  const attrRows = attributes
    .map((a) => ({ label: a.label, unit: a.unit, value: p.attributes[a.key] }))
    .filter((r) => r.value != null && r.value !== "" && !(Array.isArray(r.value) && r.value.length === 0))
    .map((r) => ({ label: r.label, value: `${Array.isArray(r.value) ? r.value.join(", ") : typeof r.value === "boolean" ? (r.value ? "Yes" : "No") : String(r.value)}${r.unit ? ` ${r.unit}` : ""}` }));
  const specs = [...attrRows, ...p.specifications];
  const related = await relatedProducts(viewer?.id ?? null, p.id, p.category_id, 4);

  return (
    <>
      <Breadcrumbs items={[{ label: "Home", href: "/" }, ...lineage.map((c) => ({ label: c.name, href: `/c/${c.slug}` })), { label: p.name }]} />
      {!live && (
        <p className="mt-4 rounded-[var(--radius-s)] border border-dashed border-rule px-4 py-3 text-[0.92rem] text-ink-muted">
          Preview: this listing is {p.approval_status.replace(/_/g, " ")} and {p.publication_status}. Customers can’t see it yet.
        </p>
      )}
      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="grid gap-3">
          <div className="aspect-square overflow-hidden rounded-[var(--radius-m)] bg-[#f4f5f8]">
            {images[0] ? (
              <img src={imageUrl(images[0].file_id, 1200)!} alt={images[0].alt || p.name} className="size-full object-contain p-6" />
            ) : (
              <div className="grid size-full place-items-center text-[#5c6372]">No photo yet</div>
            )}
          </div>
          {images.length > 1 && (
            <ul className="grid grid-cols-5 gap-2">
              {images.slice(1, 6).map((img) => (
                <li key={img.file_id} className="aspect-square overflow-hidden rounded-[var(--radius-s)] bg-[#f4f5f8]">
                  <a href={imageUrl(img.file_id, 1200)!} target="_blank" rel="noopener"><img src={imageUrl(img.file_id, 320)!} alt={img.alt || ""} className="size-full object-contain p-1.5" /></a>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid content-start gap-5">
          <div>
            <p className="text-[0.9rem] text-ink-muted">
              Sold by <Link href={`/store/${p.store_slug}`} className="font-semibold text-ink underline decoration-rule underline-offset-4 hover:decoration-accent">{p.store_name}</Link>
              {p.brand_name && <> · {p.brand_name}</>}
            </p>
            <h1 className="mt-2 font-display text-[length:var(--text-step-3)] font-semibold leading-tight tracking-[-0.02em]">{p.name}</h1>
            <p className="mt-3 text-ink-muted">{p.short_description}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {p.requires_fitting && <Badge tone="provisional">Needs professional fitting</Badge>}
              {p.selling_mode !== "fixed" && <Badge tone="accent">Quotation available</Badge>}
              {p.rating_count > 0 && <Badge>{Number(p.rating_avg).toFixed(1)}★ from {p.rating_count} verified reviews</Badge>}
            </div>
          </div>
          {priced ? (
            <AddToCart
              back={`/p/${p.slug}`}
              quoteHref={quoteHref}
              variants={variants.map((v) => {
                const available = v.price_minor != null && (!v.track_stock || v.stock > 0);
                return {
                  id: v.id,
                  label: v.name,
                  priceText: v.price_minor != null ? money(v.price_minor, p.currency) : "Price on quotation",
                  compareText: v.compare_at_minor && v.price_minor != null && v.compare_at_minor > v.price_minor ? money(v.compare_at_minor, p.currency) : null,
                  available,
                  stockText: !v.track_stock ? "Made or supplied to order" : v.stock > 10 ? "In stock" : v.stock > 0 ? `Only ${v.stock} left` : "Out of stock",
                };
              })}
            />
          ) : (
            <div className="grid gap-3 rounded-[var(--radius-m)] border border-rule p-5">
              <p className="font-semibold">Priced by quotation</p>
              <p className="text-[0.93rem] text-ink-muted">Custom devices are priced after the vendor reviews your needs. You can share measurements and documents privately.</p>
              {quoteHref && <Link href={quoteHref} className="inline-flex min-h-12 w-fit items-center rounded-full bg-accent px-6 font-semibold text-accent-ink">Request a quote</Link>}
            </div>
          )}
          <dl className="grid gap-2 border-t border-rule pt-5 text-[0.92rem]">
            <div className="flex justify-between gap-4"><dt className="text-ink-muted">Delivery</dt><dd>{p.delivery_days_min != null ? `${p.delivery_days_min}–${p.delivery_days_max ?? p.delivery_days_min} days` : "Confirmed by the vendor"}{p.store_delivery_fee_minor > 0 && ` · fee ${money(p.store_delivery_fee_minor, p.currency)}`}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-ink-muted">Returns</dt><dd>{p.returnable ? `Within ${p.return_window_days ?? 7} days` : "Not returnable"}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-ink-muted">SKU</dt><dd>{p.sku}</dd></div>
          </dl>
        </div>
      </div>

      <div className="mt-14 grid gap-12 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <section aria-labelledby="desc-title">
          <h2 id="desc-title" className="mb-4 text-[1.2rem] font-semibold">Description</h2>
          <div className="grid max-w-[68ch] gap-3 whitespace-pre-line text-ink-muted">{p.description}</div>
        </section>
        {specs.length > 0 && (
          <section aria-labelledby="spec-title">
            <h2 id="spec-title" className="mb-4 text-[1.2rem] font-semibold">Specifications</h2>
            <dl className="divide-y divide-[var(--rule)] rounded-[var(--radius-m)] border border-rule text-[0.92rem]">
              {specs.map((s) => (
                <div key={s.label} className="grid grid-cols-2 gap-4 px-4 py-2.5"><dt className="text-ink-muted">{s.label}</dt><dd>{s.value}</dd></div>
              ))}
            </dl>
          </section>
        )}
      </div>

      <section aria-labelledby="reviews-title" className="mt-14">
        <h2 id="reviews-title" className="mb-4 text-[1.2rem] font-semibold">Reviews</h2>
        {reviews.length === 0 ? (
          <p className="text-ink-muted">No reviews yet. Only customers who bought this item can review it.</p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {reviews.map((r) => (
              <li key={r.id} className="rounded-[var(--radius-m)] border border-rule p-4">
                <p className="font-semibold" aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}<span className="text-ink-muted">{"★".repeat(5 - r.rating)}</span></p>
                {r.body && <p className="mt-2 text-[0.93rem] text-ink-muted">{r.body}</p>}
                <p className="mt-2 text-[0.8rem] text-ink-muted">Verified purchase · {fmtDate(r.created_at)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {related.length > 0 && (
        <section className="mt-14">
          <SectionHeading title="Related products" href={`/c/${p.category_slug}`} />
          <ProductGrid items={related} />
        </section>
      )}
    </>
  );
}

export default function ProductPage(props: Props) {
  return (
    <Container className="pb-20 pt-8">
      <Suspense fallback={<p className="text-ink-muted">Loading product…</p>}>
        <ProductView {...props} />
      </Suspense>
    </Container>
  );
}
