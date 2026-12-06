import Link from "next/link";
import { discountPercent, imageUrl, money } from "@/lib/format";
import type { ProductCard as Card } from "@/server/catalogue/queries";

export function ProductCard({ p }: { p: Card }) {
  const off = discountPercent(p.price_minor, p.compare_at_minor);
  const img = imageUrl(p.image_file_id, 640);
  const quoteOnly = p.selling_mode === "quote" || p.price_minor == null;
  return (
    <article className="group relative flex w-full flex-col overflow-hidden rounded-[var(--radius-m)] border border-rule bg-surface-raised">
      <div className="relative aspect-square bg-[#f4f5f8]">
        {img ? (
          <img src={img} srcSet={`${imageUrl(p.image_file_id, 320)} 320w, ${img} 640w`} sizes="(min-width:1024px) 280px, 50vw"
            alt="" loading="lazy" className="size-full object-contain p-3 transition-transform duration-500 group-hover:scale-[1.03]" />
        ) : (
          <div className="grid size-full place-items-center text-[0.85rem] text-[#5c6372]">No photo yet</div>
        )}
        {off && <span className="absolute left-3 top-3 rounded-full bg-accent px-2.5 py-0.5 text-[0.78rem] font-bold text-accent-ink">−{off}%</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <h3 className="line-clamp-2 text-[0.98rem] font-semibold leading-snug">
          <Link href={`/p/${p.slug}`} className="after:absolute after:inset-0">{p.name}</Link>
        </h3>
        <p className="text-[0.82rem] text-ink-muted">{p.store_name}</p>
        <div className="mt-auto flex flex-wrap items-baseline gap-x-2 pt-2">
          {quoteOnly ? (
            <span className="text-[0.95rem] font-semibold">Price on quotation</span>
          ) : (
            <>
              <span className="text-[1.05rem] font-bold">{money(p.price_minor, p.currency)}</span>
              {off && <s className="text-[0.85rem] text-ink-muted">{money(p.compare_at_minor, p.currency)}</s>}
            </>
          )}
        </div>
        <p className="text-[0.8rem] text-ink-muted">
          {quoteOnly ? "Request a quote" : p.in_stock ? "In stock" : "Out of stock"}
          {p.rating_count > 0 && ` · ${Number(p.rating_avg).toFixed(1)}★ (${p.rating_count})`}
        </p>
      </div>
    </article>
  );
}

export function ProductGrid({ items, empty }: { items: Card[]; empty?: React.ReactNode }) {
  if (items.length === 0) return <>{empty ?? null}</>;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
      {items.map((p) => <li key={p.id} className="flex"><ProductCard p={p} /></li>)}
    </ul>
  );
}
