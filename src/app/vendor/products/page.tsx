import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, SubmitButton } from "@/components/forms/ActionForm";
import { SelectAll } from "@/components/forms/SelectAll";
import { VendorBanner } from "@/components/vendor/SubscriptionBanner";
import { imageUrl, money } from "@/lib/format";
import { asService } from "@/server/db";
import { requireVendorPage } from "@/server/vendors/guard";
import { bulkProductsAction } from "../actions";

export const metadata: Metadata = { title: "Products · Vendor", robots: { index: false } };

async function List() {
  const { vendor } = await requireVendorPage("/vendor/products", { approved: true });
  const rows = await asService((sql) => sql.query<{ id: string; name: string; sku: string; approval_status: string; publication_status: string; currency: string; min_price: number | null; stock: number; image: string | null }>(
    `select p.id, p.name, p.sku, p.approval_status, p.publication_status, p.currency,
            (select min(price_minor) from product_variants v where v.product_id = p.id and v.is_active) min_price,
            (select coalesce(sum(stock), 0)::int from product_variants v where v.product_id = p.id and v.is_active and v.track_stock) stock,
            (select file_id from product_images i where i.product_id = p.id and i.moderation = 'approved' order by is_primary desc, sort limit 1) image
       from products p where p.vendor_id = $1 and p.publication_status <> 'archived' order by p.updated_at desc`, [vendor.id]));
  return (
    <>
      <VendorBanner v={vendor} />
      <ActionForm action={bulkProductsAction} submit="Submit ticked for approval"
        secondary={<><SubmitButton label="Publish ticked" name="op" value="publish" variant="secondary" /><SubmitButton label="Unpublish ticked" name="op" value="unpublish" variant="secondary" /></>}>
      {rows.length > 0 && <p className="-mb-2 flex flex-wrap items-center justify-between gap-2 text-[0.88rem] text-ink-muted"><SelectAll />Drafts need a photo before they can be submitted. Only approved products can be published.</p>}
      <Table head={["", "Product", "Price from", "Stock", "Approval", "Shop"]} empty="No products yet. Add your first one."
        rows={rows.map((p) => [
          <input key="c" type="checkbox" name="ids" value={p.id} aria-label={`Select ${p.name}`} className="size-4 accent-[var(--accent)]" />,
          <Link key="n" href={`/vendor/products/${p.id}`} className="flex items-center gap-3 hover:underline">
            {p.image ? <img src={imageUrl(p.image, 320)!} alt="" className="size-10 rounded bg-white object-contain" /> : <span className="size-10 rounded bg-surface-sunken" />}
            <span>{p.name}<span className="block text-[0.8rem] text-ink-muted">{p.sku}</span></span>
          </Link>,
          p.min_price != null ? money(p.min_price, p.currency) : "Quotation",
          p.stock,
          <Status key="a" value={p.approval_status} />,
          <Status key="p" value={p.publication_status} />,
        ])} />
      </ActionForm>
    </>
  );
}

export default function VendorProducts() {
  return (
    <>
      <PageTitle actions={<span className="flex flex-wrap gap-2"><Link href="/vendor/products/import" className="inline-flex min-h-11 items-center rounded-full border border-rule px-5 font-semibold hover:border-accent">Import from spreadsheet</Link><Link href="/vendor/products/new" className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 font-semibold text-accent-ink">Add product</Link></span>}>Products</PageTitle>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List /></Suspense>
    </>
  );
}
