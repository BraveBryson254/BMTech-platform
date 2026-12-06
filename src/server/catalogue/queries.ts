import "server-only";
import { asUser, one, type Sql } from "@/server/db";

export interface Category {
  id: string;
  parent_id: string | null;
  slug: string;
  name: string;
  description: string | null;
  image_file_id: string | null;
  image_credit: string | null;
  is_healthcare: boolean;
  is_active: boolean;
  sort: number;
}

export interface AttributeDef {
  key: string;
  label: string;
  type: "text" | "number" | "boolean" | "enum" | "multi_enum";
  options: string[] | null;
  unit: string | null;
  is_filterable: boolean;
  is_required: boolean;
}

export interface ProductCard {
  id: string;
  slug: string;
  name: string;
  short_description: string;
  currency: string;
  selling_mode: "fixed" | "quote" | "both";
  price_minor: number | null;
  compare_at_minor: number | null;
  in_stock: boolean;
  image_file_id: string | null;
  store_name: string;
  store_slug: string;
  rating_avg: string | null;
  rating_count: number;
}

export type SortKey = "relevance" | "newest" | "price_asc" | "price_desc" | "popular" | "rating";
export const PAGE_SIZE = 24;

const CARD_SELECT = `
  p.id, p.slug, p.name, p.short_description, p.currency, p.selling_mode, p.rating_avg, p.rating_count,
  pr.price_minor, pr.compare_at_minor, coalesce(pr.in_stock, false) in_stock,
  (select file_id from product_images i where i.product_id = p.id and i.moderation = 'approved'
     order by i.is_primary desc, i.sort limit 1) image_file_id,
  s.name store_name, s.slug store_slug`;

const PRICE_JOIN = `
  left join lateral (
    select min(v.price_minor) price_minor,
           (array_agg(v.compare_at_minor order by v.price_minor nulls last))[1] compare_at_minor,
           bool_or(not v.track_stock or v.stock > 0) in_stock
      from product_variants v where v.product_id = p.id and v.is_active
  ) pr on true
  join stores s on s.id = p.store_id`;

export async function categoryTree(viewerId: string | null): Promise<(Category & { children: Category[] })[]> {
  const rows = await asUser(viewerId, (sql) =>
    sql.query<Category>("select * from categories where is_active order by sort, name"),
  );
  const roots = rows.filter((c) => !c.parent_id);
  return roots.map((r) => ({ ...r, children: rows.filter((c) => c.parent_id === r.id) }));
}

/** A category with its ancestors (for breadcrumbs) and the attribute schema it inherits. */
export async function categoryBySlug(viewerId: string | null, slug: string) {
  return asUser(viewerId, async (sql) => {
    const category = await one<Category>(sql, "select * from categories where slug = $1 and is_active", [slug]);
    if (!category) return null;
    const lineage = await sql.query<Category>(
      `with recursive up as (
         select * from categories where id = $1
         union all select c.* from categories c join up on c.id = up.parent_id)
       select * from up`,
      [category.id],
    );
    const attributes = await attributesFor(sql, category.id);
    const children = await sql.query<Category>("select * from categories where parent_id = $1 and is_active order by sort", [category.id]);
    // Related: siblings under the same parent, or the other top-level categories.
    const related = await sql.query<Category>(
      `select * from categories where is_active and id <> $1 and parent_id is not distinct from $2 order by sort limit 8`,
      [category.id, category.parent_id],
    );
    // The category's own photo, else the nearest ancestor's (lineage runs from the category upwards).
    const pictured = lineage.find((c) => c.image_file_id);
    const photo = pictured ? { fileId: pictured.image_file_id!, credit: pictured.image_credit } : null;
    return { category, ancestors: lineage.slice(1).reverse(), attributes, children, related, photo };
  });
}

export async function attributesFor(sql: Sql, categoryId: string): Promise<AttributeDef[]> {
  return sql.query<AttributeDef>(
    `with recursive up as (
       select id, parent_id, 0 depth from categories where id = $1
       union all select c.id, c.parent_id, up.depth + 1 from categories c join up on c.id = up.parent_id)
     select distinct on (a.key) a.key, a.label, a.type, a.options, a.unit, a.is_filterable, a.is_required
       from attribute_definitions a join up on up.id = a.category_id
      order by a.key, up.depth`,
    [categoryId],
  ).then((rows) => rows.sort((a, b) => a.label.localeCompare(b.label)));
}

export interface SearchParams {
  q?: string;
  category?: string;
  brand?: string;
  store?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  offers?: boolean;
  mode?: "fixed" | "quote";
  attrs?: Record<string, string[]>;
  sort?: SortKey;
  page?: number;
  pageSize?: number;
}

export interface Facet {
  key: string;
  label: string;
  values: { value: string; count: number }[];
}

/** Server-side search, filtering, sorting and paging. RLS limits results to visible products. */
export async function searchProducts(viewerId: string | null, params: SearchParams, attributes: AttributeDef[] = []) {
  return asUser(viewerId, async (sql) => {
    const where: string[] = ["true"];
    const args: unknown[] = [];
    const arg = (v: unknown) => {
      args.push(v);
      return `$${args.length}`;
    };
    const q = params.q?.trim().slice(0, 100);
    if (q) {
      const a = arg(q);
      where.push(`(p.search @@ (websearch_to_tsquery('english', ${a}) || websearch_to_tsquery('simple', ${a})) or p.name % ${a} or p.sku ilike ${a}
                   or exists (select 1 from brands b where b.id = p.brand_id and b.name ilike ${a}))`);
    }
    if (params.category) {
      where.push(`p.category_id in (with recursive down as (
        select id from categories where slug = ${arg(params.category)}
        union all select c.id from categories c join down on c.parent_id = down.id) select id from down)`);
    }
    if (params.brand) where.push(`p.brand_id = (select id from brands where slug = ${arg(params.brand)})`);
    if (params.store) where.push(`s.slug = ${arg(params.store)}`);
    if (params.mode === "quote") where.push(`p.selling_mode in ('quote', 'both')`);
    if (params.mode === "fixed") where.push(`p.selling_mode in ('fixed', 'both')`);
    if (params.minPrice != null) where.push(`pr.price_minor >= ${arg(params.minPrice)}`);
    if (params.maxPrice != null) where.push(`pr.price_minor <= ${arg(params.maxPrice)}`);
    if (params.inStock) where.push(`coalesce(pr.in_stock, false)`);
    if (params.offers) where.push(`pr.compare_at_minor > pr.price_minor`);
    const baseWhere = [...where];
    for (const def of attributes.filter((d) => d.is_filterable)) {
      const values = params.attrs?.[def.key]?.filter(Boolean);
      if (!values?.length) continue;
      const k = arg(def.key);
      if (def.type === "multi_enum") where.push(`p.attributes -> ${k} ?| ${arg(values)}::text[]`);
      else if (def.type === "boolean") where.push(`(p.attributes ->> ${k}) = ${arg(values[0] === "true" ? "true" : "false")}`);
      else where.push(`lower(p.attributes ->> ${k}) = any(${arg(values.map((v) => v.toLowerCase()))}::text[])`);
    }
    const sort = params.sort ?? (q ? "relevance" : "newest");
    const order = {
      relevance: q ? `ts_rank(p.search, websearch_to_tsquery('english', $1) || websearch_to_tsquery('simple', $1)) + similarity(p.name, $1) desc` : "p.published_at desc",
      newest: "p.published_at desc nulls last",
      price_asc: "pr.price_minor asc nulls last",
      price_desc: "pr.price_minor desc nulls last",
      popular: "p.sales_count desc, p.view_count desc",
      rating: "p.rating_avg desc nulls last, p.rating_count desc",
    }[sort];
    const pageSize = params.pageSize ?? PAGE_SIZE;
    const page = Math.max(1, Math.min(params.page ?? 1, 500));
    const from = `from products p ${PRICE_JOIN}`;
    const countArgs = [...args];
    const items = await sql.query<ProductCard>(
      `select ${CARD_SELECT} ${from} where ${where.join(" and ")} order by ${order}, p.id
       limit ${pageSize} offset ${(page - 1) * pageSize}`,
      args,
    );
    const total = (await sql.query<{ n: number }>(`select count(*)::int n ${from} where ${where.join(" and ")}`, countArgs))[0].n;

    // Facet counts for filterable attributes over the unfiltered-by-attribute set.
    const facets: Facet[] = [];
    const baseArgs = args.slice(0, countBaseArgs(baseWhere, args));
    for (const def of attributes.filter((d) => d.is_filterable)) {
      const k = `$${baseArgs.length + 1}`;
      const valueExpr =
        def.type === "multi_enum" ? `jsonb_array_elements_text(p.attributes -> ${k})` : `p.attributes ->> ${k}`;
      const rows = await sql.query<{ value: string; count: number }>(
        `select v value, count(*)::int count from (select ${valueExpr} v ${from} where ${baseWhere.join(" and ")}) x
          where v is not null and v <> '' group by v order by count desc, v limit 30`,
        [...baseArgs, def.key],
      );
      if (rows.length) facets.push({ key: def.key, label: def.label, values: rows });
    }
    return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), facets };
  });
}

/** Number of positional args referenced by the base (non-attribute) filters. */
function countBaseArgs(baseWhere: string[], args: unknown[]): number {
  const max = Math.max(0, ...baseWhere.flatMap((w) => [...w.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]))));
  return Math.min(max, args.length);
}

export async function productCards(viewerId: string | null, kind: "featured" | "trending" | "new" | "offers" | "recent", limit = 8) {
  return asUser(viewerId, async (sql) => {
    const base = `select ${CARD_SELECT} from products p ${PRICE_JOIN}`;
    switch (kind) {
      case "featured":
        return sql.query<ProductCard>(`${base} where p.is_featured or exists (select 1 from featured_items f where f.kind = 'product' and f.ref_id = p.id)
          order by p.published_at desc limit ${limit}`);
      case "trending":
        return sql.query<ProductCard>(`${base} where p.sales_count + p.view_count > 0 order by p.sales_count * 5 + p.view_count desc limit ${limit}`);
      case "new":
        return sql.query<ProductCard>(`${base} order by p.published_at desc nulls last limit ${limit}`);
      case "offers":
        return sql.query<ProductCard>(`${base} where pr.compare_at_minor > pr.price_minor order by (pr.compare_at_minor - pr.price_minor)::float / pr.compare_at_minor desc limit ${limit}`);
      case "recent":
        if (!viewerId) return [];
        return sql.query<ProductCard>(
          `${base} join recently_viewed rv on rv.product_id = p.id and rv.user_id = $1 order by rv.viewed_at desc limit ${limit}`,
          [viewerId],
        );
    }
  });
}

export interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  sku: string;
  short_description: string;
  description: string;
  manufacturer: string | null;
  model: string | null;
  brand_name: string | null;
  brand_slug: string | null;
  category_id: string;
  category_slug: string;
  category_name: string;
  vendor_id: string;
  store_id: string;
  store_name: string;
  store_slug: string;
  store_logo: string | null;
  store_delivery_fee_minor: number;
  store_return_policy: string | null;
  specifications: { label: string; value: string }[];
  attributes: Record<string, unknown>;
  selling_mode: "fixed" | "quote" | "both";
  currency: string;
  requires_fitting: boolean;
  delivery_days_min: number | null;
  delivery_days_max: number | null;
  returnable: boolean;
  return_window_days: number | null;
  rating_avg: string | null;
  rating_count: number;
  approval_status: string;
  publication_status: string;
}

export interface Variant {
  id: string;
  sku: string;
  name: string;
  options: Record<string, string>;
  price_minor: number | null;
  compare_at_minor: number | null;
  stock: number;
  track_stock: boolean;
  is_default: boolean;
}

export async function productBySlug(viewerId: string | null, slug: string) {
  return asUser(viewerId, async (sql) => {
    const product = await one<ProductDetail>(
      sql,
      `select p.*, b.name brand_name, b.slug brand_slug, c.slug category_slug, c.name category_name,
              s.name store_name, s.slug store_slug, s.logo_file_id store_logo, s.delivery_fee_minor store_delivery_fee_minor,
              s.return_policy store_return_policy
         from products p join categories c on c.id = p.category_id join stores s on s.id = p.store_id
         left join brands b on b.id = p.brand_id
        where p.slug = $1`,
      [slug],
    );
    if (!product) return null;
    const [variants, images, attributes, reviews] = await Promise.all([
      sql.query<Variant>(
        "select id, sku, name, options, price_minor, compare_at_minor, stock, track_stock, is_default from product_variants where product_id = $1 and is_active order by is_default desc, price_minor nulls last, name",
        [product.id],
      ),
      sql.query<{ file_id: string; alt: string }>(
        "select file_id, alt from product_images where product_id = $1 and moderation = 'approved' order by is_primary desc, sort",
        [product.id],
      ),
      attributesFor(sql, product.category_id),
      sql.query<{ id: string; rating: number; body: string | null; created_at: Date }>(
        "select id, rating, body, created_at from reviews where product_id = $1 order by created_at desc limit 20",
        [product.id],
      ),
    ]);
    const lineage = await sql.query<Category>(
      `with recursive up as (select * from categories where id = $1 union all select c.* from categories c join up on c.id = up.parent_id)
       select * from up`,
      [product.category_id],
    );
    return { product, variants, images, attributes, reviews, lineage: lineage.reverse() };
  });
}

export async function relatedProducts(viewerId: string | null, productId: string, categoryId: string, limit = 8) {
  return asUser(viewerId, (sql) =>
    sql.query<ProductCard>(
      `select ${CARD_SELECT} from products p ${PRICE_JOIN} where p.category_id = $1 and p.id <> $2
        order by p.sales_count desc, p.published_at desc limit ${limit}`,
      [categoryId, productId],
    ),
  );
}

export async function brandsList(viewerId: string | null) {
  return asUser(viewerId, (sql) => sql.query<{ id: string; slug: string; name: string }>("select id, slug, name from brands where is_active order by name"));
}
