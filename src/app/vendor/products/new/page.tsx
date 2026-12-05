import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input } from "@/components/forms/ActionForm";
import { CategoryPicker } from "@/components/vendor/CategoryPicker";
import { ProductFields } from "@/components/vendor/ProductFields";
import { attributesFor } from "@/server/catalogue/queries";
import { asService } from "@/server/db";
import { requireVendorPage } from "@/server/vendors/guard";
import { productAction } from "../../actions";

export const metadata: Metadata = { title: "New product · Vendor", robots: { index: false } };
type Props = { searchParams: Promise<{ category?: string }> };

async function NewProduct({ searchParams }: Props) {
  await requireVendorPage("/vendor/products/new", { approved: true });
  const { category } = await searchParams;
  const valid = category && /^[0-9a-f-]{36}$/.test(category) ? category : undefined;
  const { attributes, brands } = await asService(async (sql) => ({
    attributes: valid ? await attributesFor(sql, valid) : [],
    brands: await sql.query<{ id: string; name: string }>("select id, name from brands where is_active order by name"),
  }));
  return (
    <div className="grid gap-6">
      <Card><CategoryPicker current={valid} action="/vendor/products/new" /></Card>
      {valid && (
        <Card>
          <ActionForm action={productAction} submit="Save draft">
            <input type="hidden" name="categoryId" value={valid} />
            <ProductFields attributes={attributes} brands={brands} isNew />
            <fieldset className="grid gap-5 rounded-[var(--radius-m)] border border-rule p-4">
              <legend className="px-1 font-semibold">Price and stock</legend>
              <div className="grid gap-5 sm:grid-cols-3">
                <Input label="Price (KES)" name="price" inputMode="decimal" optional hint="Leave blank for quotation only." />
                <Input label="Original price (KES)" name="compareAt" inputMode="decimal" optional hint="Shows a discount when higher." />
                <Input label="Stock" name="stock" type="number" min={0} defaultValue={0} />
              </div>
              <Checkbox name="madeToOrder" label="Made or supplied to order (don't track stock)" />
            </fieldset>
            <p className="text-[0.9rem] text-ink-muted">Next you’ll add photos and options, then submit it for approval.</p>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}

export default function NewProductPage(props: Props) {
  return <><PageTitle>Add a product</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><NewProduct {...props} /></Suspense></>;
}
