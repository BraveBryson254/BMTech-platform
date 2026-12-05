import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input } from "@/components/forms/ActionForm";
import { CategoryPicker } from "@/components/vendor/CategoryPicker";
import { ProductFields, type ProductValues } from "@/components/vendor/ProductFields";
import { VendorBanner } from "@/components/vendor/SubscriptionBanner";
import { imageUrl, money, toMajorInput } from "@/lib/format";
import { attributesFor } from "@/server/catalogue/queries";
import { asService, one } from "@/server/db";
import { requireVendorPage } from "@/server/vendors/guard";
import { imageAction, imageOpAction, productAction, productStateAction, stockAction, variantAction } from "../../actions";

export const metadata: Metadata = { title: "Edit product · Vendor", robots: { index: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ category?: string; created?: string }> };

async function Editor({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const { vendor } = await requireVendorPage(`/vendor/products/${id}`, { approved: true });
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await asService(async (sql) => {
    const p = await one<ProductValues & { id: string; slug: string; category_id: string; approval_status: string; approval_note: string | null; publication_status: string; currency: string }>(
      sql, "select * from products where id = $1 and vendor_id = $2", [id, vendor.id]);
    if (!p) return null;
    const categoryId = sp.category && /^[0-9a-f-]{36}$/.test(sp.category) ? sp.category : p.category_id;
    return {
      p, categoryId,
      attributes: await attributesFor(sql, categoryId),
      brands: await sql.query<{ id: string; name: string }>("select id, name from brands where is_active order by name"),
      variants: await sql.query<{ id: string; name: string; sku: string; price_minor: number | null; compare_at_minor: number | null; stock: number; track_stock: boolean; is_active: boolean; is_default: boolean }>(
        "select id, name, sku, price_minor, compare_at_minor, stock, track_stock, is_active, is_default from product_variants where product_id = $1 order by is_default desc, created_at", [id]),
      images: await sql.query<{ id: string; file_id: string; alt: string; is_primary: boolean }>(
        "select id, file_id, alt, is_primary from product_images where product_id = $1 and moderation = 'approved' order by is_primary desc, sort", [id]),
    };
  });
  if (!data) notFound();
  const { p, variants, images } = data;
  const canSubmit = ["draft", "rejected", "changes_requested"].includes(p.approval_status);
  const state = (op: string, label: string) => (
    <ActionForm key={op} action={productStateAction} submit={label} className="gap-2">
      <input type="hidden" name="productId" value={p.id} /><input type="hidden" name="op" value={op} />
    </ActionForm>
  );
  return (
    <>
      <PageTitle sub={<span className="flex flex-wrap items-center gap-2"><Status value={p.approval_status} /><Status value={p.publication_status} />
        {p.publication_status === "published" && <Link href={`/p/${p.slug}`} className="text-[0.9rem] underline">View in shop</Link>}</span>}>
        {p.name}
      </PageTitle>
      <VendorBanner v={vendor} />
      {sp.created && <p className="mb-6 rounded-[var(--radius-m)] border border-accent px-4 py-3">Draft saved. Add at least one photo, then submit it for approval.</p>}
      {p.approval_note && p.approval_status !== "approved" && <p className="mb-6 rounded-[var(--radius-m)] border border-[#f2a93b] px-4 py-3">BMTech’s note: {p.approval_note}</p>}
      <Card className="mb-6">
        <div className="flex flex-wrap items-start gap-4">
          {canSubmit && state("submit", "Submit for approval")}
          {p.approval_status === "approved" && p.publication_status !== "published" && state("publish", "Publish")}
          {p.publication_status === "published" && state("unpublish", "Unpublish")}
          {state("archive", "Archive")}
        </div>
        <p className="mt-3 text-[0.88rem] text-ink-muted">Changing the details of an approved product sends it back for approval and unpublishes it until then. Price and stock changes don’t.</p>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <Card><CategoryPicker current={data.categoryId} action={`/vendor/products/${p.id}`} /></Card>
          <Card>
            <h2 className="mb-4 font-semibold">Details</h2>
            <ActionForm action={productAction} submit="Save details">
              <input type="hidden" name="productId" value={p.id} />
              <input type="hidden" name="categoryId" value={data.categoryId} />
              <input type="hidden" name="sku" value={p.sku} />
              <ProductFields v={p} attributes={data.attributes} brands={data.brands} isNew={false} />
            </ActionForm>
          </Card>
        </div>
        <div className="grid content-start gap-6">
          <Card>
            <h2 className="mb-3 font-semibold">Photos</h2>
            {images.length > 0 && (
              <ul className="mb-4 grid grid-cols-3 gap-3">
                {images.map((img) => (
                  <li key={img.id} className="grid gap-1.5">
                    <img src={imageUrl(img.file_id, 320)!} alt={img.alt} className="aspect-square rounded-[var(--radius-s)] bg-white object-contain" />
                    <form action={imageOpAction} className="flex justify-between text-[0.8rem]">
                      <input type="hidden" name="imageId" value={img.id} /><input type="hidden" name="productId" value={p.id} />
                      {img.is_primary ? <span className="text-ink-muted">Main photo</span> : <button name="op" value="primary" className="hover:underline">Make main</button>}
                      <button name="op" value="remove" className="text-[#ff8a8a] hover:underline">Remove</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={imageAction} submit="Upload photo" encType="multipart/form-data">
              <input type="hidden" name="productId" value={p.id} />
              <Input label="Photo" name="image" type="file" accept="image/jpeg,image/png,image/webp" hint="At least 400 × 400 px, up to 8 MB. It's placed on a white square." />
              <Input label="Describe the photo" name="alt" optional hint="For people using screen readers." />
            </ActionForm>
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">Options, prices and stock</h2>
            <Table head={["Option", "Price", "Stock", ""]} empty="No options."
              rows={variants.map((v) => [
                <span key="n">{v.name}{!v.is_active && " (hidden)"}<span className="block text-[0.78rem] text-ink-muted">{v.sku}</span></span>,
                v.price_minor != null ? money(v.price_minor, p.currency) : "Quotation",
                v.track_stock ? (
                  <ActionForm key="s" action={stockAction} submit="Set" className="flex items-end gap-2">
                    <input type="hidden" name="variantId" value={v.id} /><input type="hidden" name="productId" value={p.id} />
                    <input aria-label={`Stock for ${v.name}`} name="stock" type="number" min={0} defaultValue={v.stock} className="h-10 w-20 rounded border border-rule bg-surface-sunken px-2" />
                  </ActionForm>
                ) : "To order",
                <details key="e"><summary className="cursor-pointer text-[0.85rem] font-semibold">Edit</summary>
                  <div className="mt-3 w-72"><VariantForm productId={p.id} v={v} /></div>
                </details>,
              ])} />
            <details className="mt-4"><summary className="cursor-pointer font-semibold">Add an option (size, side, colour…)</summary><div className="mt-3"><VariantForm productId={p.id} /></div></details>
          </Card>
        </div>
      </div>
    </>
  );
}

function VariantForm({ productId, v }: { productId: string; v?: { id: string; name: string; sku: string; price_minor: number | null; compare_at_minor: number | null; track_stock: boolean; is_active: boolean } }) {
  return (
    <ActionForm action={variantAction} submit={v ? "Save option" : "Add option"}>
      <input type="hidden" name="productId" value={productId} /><input type="hidden" name="variantId" value={v?.id ?? ""} />
      <Input label="Option name" name="name" defaultValue={v?.name} hint="For example: Size M, Left." required />
      <Input label="SKU" name="sku" defaultValue={v?.sku} required />
      <Input label="Price (KES)" name="price" inputMode="decimal" defaultValue={toMajorInput(v?.price_minor)} optional />
      <Input label="Original price (KES)" name="compareAt" inputMode="decimal" defaultValue={toMajorInput(v?.compare_at_minor)} optional />
      <Checkbox name="madeToOrder" label="Made to order (don't track stock)" defaultChecked={v ? !v.track_stock : false} />
      <Checkbox name="isActive" label="Available to buy" defaultChecked={v?.is_active ?? true} />
    </ActionForm>
  );
}

export default function EditProductPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Editor {...props} /></Suspense>;
}
