import Link from "next/link";
import { parseMajor, toMajorInput } from "@/lib/format";
import { getViewer } from "@/server/auth/session";
import { brandsList, searchProducts, type AttributeDef, type SearchParams, type SortKey } from "@/server/catalogue/queries";
import { EmptyState } from "./EmptyState";
import { Pagination } from "./Pagination";
import { ProductGrid } from "./ProductCard";

export type RawParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const many = (v: string | string[] | undefined) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const SORTS: { value: SortKey; label: string }[] = [
  { value: "relevance", label: "Best match" },
  { value: "newest", label: "Newest" },
  { value: "popular", label: "Most popular" },
  { value: "rating", label: "Top rated" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

/** URL search params → validated search input. Unknown values are dropped, not trusted. */
export function readSearch(raw: RawParams, attributes: AttributeDef[]): SearchParams {
  const sort = first(raw.sort) as SortKey | undefined;
  const mode = first(raw.mode);
  const attrs: Record<string, string[]> = {};
  for (const a of attributes) {
    const v = many(raw[`a.${a.key}`]).filter((x) => x.length <= 80).slice(0, 10);
    if (v.length) attrs[a.key] = v;
  }
  return {
    q: first(raw.q)?.slice(0, 100) || undefined,
    brand: first(raw.brand) || undefined,
    store: first(raw.store) || undefined,
    minPrice: parseMajor(first(raw.min) ?? null) ?? undefined,
    maxPrice: parseMajor(first(raw.max) ?? null) ?? undefined,
    inStock: first(raw.stock) === "1",
    offers: first(raw.offers) === "1",
    mode: mode === "quote" || mode === "fixed" ? mode : undefined,
    sort: SORTS.some((s) => s.value === sort) ? sort : undefined,
    page: Math.max(1, Number(first(raw.page)) || 1),
    attrs,
  };
}

const box = "min-h-10 w-full rounded-[var(--radius-s)] border border-rule bg-surface-sunken px-3 text-[0.92rem]";

/** `empty` replaces the whole browser (filters included) when nothing is listed and no filter is applied. */
export async function Browse({ raw, base, category, store, attributes = [], empty }: { raw: RawParams; base: string; category?: string; store?: string; attributes?: AttributeDef[]; empty?: React.ReactNode }) {
  const viewer = await getViewer();
  const params = { ...readSearch(raw, attributes), category, ...(store && { store }) };
  const [result, brands] = await Promise.all([searchProducts(viewer?.id ?? null, params, attributes), brandsList(viewer?.id ?? null)]);
  const facetFor = (key: string) => result.facets.find((f) => f.key === key);
  const filtered = Object.keys(raw).some((k) => k !== "page" && k !== "sort");
  if (empty && !filtered && result.total === 0) return <>{empty}</>;
  return (
    <div className="grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
      <form action={base} className="grid content-start gap-6 lg:sticky lg:top-32" aria-label="Filters">
        {params.q && <input type="hidden" name="q" value={params.q} />}
        <div className="grid gap-2">
          <label htmlFor="f-sort" className="text-[0.88rem] font-semibold">Sort by</label>
          <select id="f-sort" name="sort" defaultValue={params.sort ?? (params.q ? "relevance" : "newest")} className={box}>
            {SORTS.filter((s) => params.q || s.value !== "relevance").map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-[0.88rem] font-semibold">Price (KES)</legend>
          <div className="grid grid-cols-2 gap-2">
            <input aria-label="Minimum price" name="min" inputMode="decimal" placeholder="Min" defaultValue={toMajorInput(params.minPrice)} className={box} />
            <input aria-label="Maximum price" name="max" inputMode="decimal" placeholder="Max" defaultValue={toMajorInput(params.maxPrice)} className={box} />
          </div>
        </fieldset>
        <fieldset className="grid gap-2 text-[0.92rem]">
          <legend className="mb-2 text-[0.88rem] font-semibold">Availability</legend>
          <label className="flex items-center gap-2"><input type="checkbox" name="stock" value="1" defaultChecked={params.inStock} className="size-4 accent-[var(--accent)]" /> In stock</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="offers" value="1" defaultChecked={params.offers} className="size-4 accent-[var(--accent)]" /> On offer</label>
          <label className="flex items-center gap-2"><input type="radio" name="mode" value="" defaultChecked={!params.mode} className="size-4 accent-[var(--accent)]" /> Any way to buy</label>
          <label className="flex items-center gap-2"><input type="radio" name="mode" value="fixed" defaultChecked={params.mode === "fixed"} className="size-4 accent-[var(--accent)]" /> Buy now</label>
          <label className="flex items-center gap-2"><input type="radio" name="mode" value="quote" defaultChecked={params.mode === "quote"} className="size-4 accent-[var(--accent)]" /> Quotation</label>
        </fieldset>
        {brands.length > 0 && (
          <div className="grid gap-2">
            <label htmlFor="f-brand" className="text-[0.88rem] font-semibold">Brand</label>
            <select id="f-brand" name="brand" defaultValue={params.brand ?? ""} className={box}>
              <option value="">All brands</option>
              {brands.map((b) => <option key={b.id} value={b.slug}>{b.name}</option>)}
            </select>
          </div>
        )}
        {attributes.filter((a) => a.is_filterable).map((a) => {
          const facet = facetFor(a.key);
          const selected = params.attrs?.[a.key] ?? [];
          const values = facet?.values ?? selected.map((v) => ({ value: v, count: 0 }));
          if (!values.length) return null;
          return (
            <fieldset key={a.key} className="grid gap-1.5 text-[0.92rem]">
              <legend className="mb-2 text-[0.88rem] font-semibold">{a.label}{a.unit ? ` (${a.unit})` : ""}</legend>
              {values.map((v) => (
                <label key={v.value} className="flex items-center gap-2">
                  <input type="checkbox" name={`a.${a.key}`} value={v.value} defaultChecked={selected.includes(v.value)} className="size-4 accent-[var(--accent)]" />
                  <span className="flex-1">{a.type === "boolean" ? (v.value === "true" ? "Yes" : "No") : v.value}</span>
                  {v.count > 0 && <span className="text-ink-muted">{v.count}</span>}
                </label>
              ))}
            </fieldset>
          );
        })}
        <div className="flex gap-3">
          <button className="min-h-11 flex-1 rounded-full bg-accent px-5 font-semibold text-accent-ink">Apply filters</button>
          {filtered && <Link href={params.q ? `${base}?q=${encodeURIComponent(params.q)}` : base} className="inline-flex min-h-11 items-center px-2 text-[0.92rem] text-ink-muted hover:text-ink">Clear</Link>}
        </div>
      </form>
      <div>
        <p className="mb-4 text-[0.92rem] text-ink-muted" aria-live="polite">
          {result.total === 1 ? "1 product" : `${result.total.toLocaleString("en-KE")} products`}
          {params.q && <> for “{params.q}”</>}
        </p>
        <ProductGrid
          items={result.items}
          empty={
            <EmptyState
              title={filtered ? "No products match these filters" : "No products listed here yet"}
              body={filtered ? "Try removing a filter or searching for a broader term." : "Vendors add products after review. You can still request a quotation."}
              action={filtered ? { href: base, label: "Clear filters" } : { href: "/quotes/new", label: "Request a quotation" }}
            />
          }
        />
        <Pagination page={result.page} pages={result.pages} base={base} params={raw} />
      </div>
    </div>
  );
}
