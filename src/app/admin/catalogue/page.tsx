import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status } from "@/components/app/Panel";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";

export const metadata: Metadata = { title: "Categories · Admin", robots: { index: false } };

async function Tree() {
  await requireAdminPage("/admin/catalogue", "catalogue.manage");
  const rows = await asService((sql) =>
    sql.query<{ id: string; parent_id: string | null; name: string; slug: string; is_active: boolean; attrs: number; products: number }>(
      `select c.id, c.parent_id, c.name, c.slug, c.is_active,
              (select count(*)::int from attribute_definitions a where a.category_id = c.id) attrs,
              (select count(*)::int from products p where p.category_id = c.id) products
         from categories c order by c.sort, c.name`,
    ),
  );
  const roots = rows.filter((r) => !r.parent_id);
  const Row = ({ r, child }: { r: (typeof rows)[number]; child?: boolean }) => (
    <li className={`flex flex-wrap items-center gap-3 px-4 py-2.5 ${child ? "pl-10" : "bg-surface-raised font-semibold"}`}>
      <Link href={`/admin/catalogue/${r.id}`} className="flex-1 hover:underline">{r.name}</Link>
      <span className="text-[0.82rem] text-ink-muted">{r.attrs} attributes · {r.products} products</span>
      {!r.is_active && <Status value="inactive" />}
    </li>
  );
  return (
    <ul className="divide-y divide-[var(--rule)] overflow-hidden rounded-[var(--radius-m)] border border-rule">
      {roots.map((r) => (
        <li key={r.id}>
          <ul className="divide-y divide-[var(--rule)]">
            <Row r={r} />
            {rows.filter((c) => c.parent_id === r.id).map((c) => <Row key={c.id} r={c} child />)}
          </ul>
        </li>
      ))}
    </ul>
  );
}

export default function CategoriesPage() {
  return (
    <>
      <PageTitle actions={<Link href="/admin/catalogue/new" className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 font-semibold text-accent-ink">New category</Link>}
        sub="Categories and the attributes vendors fill in. Subcategories inherit their parent's attributes.">
        Categories
      </PageTitle>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Tree /></Suspense>
    </>
  );
}
