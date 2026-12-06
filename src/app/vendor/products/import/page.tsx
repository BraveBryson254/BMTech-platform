import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle } from "@/components/app/Panel";
import { ActionForm, Input } from "@/components/forms/ActionForm";
import { asService } from "@/server/db";
import { requireVendorPage } from "@/server/vendors/guard";
import { importAction } from "../../actions";

export const metadata: Metadata = { title: "Import products · Vendor", robots: { index: false } };

const COLUMNS: [string, string][] = [
  ["category", "Required. A category code from the list below."],
  ["name", "Required. 3 to 160 characters."],
  ["sku", "Required. Your own stock code: letters, digits, dots, dashes."],
  ["short_description", "Required. 10 to 300 characters, shown on product cards."],
  ["description", "Required. At least 30 characters."],
  ["price_kes", "Selling price in KES, e.g. 4500. Leave blank to sell by quotation only."],
  ["original_price_kes", "Optional. A higher earlier price, to show a discount."],
  ["stock", "Units in stock. Ignored when made_to_order is yes."],
  ["made_to_order", "yes if you make or order it per customer."],
  ["selling_mode", "fixed, quote or both. Blank means fixed when there is a price."],
  ["specifications", "Optional. Label: value pairs separated by semicolons, e.g. Material: carbon fibre; Weight: 1.2 kg"],
  ["requires_fitting / returnable", "yes or blank. When returnable, fill return_days."],
  ["delivery_days_min / delivery_days_max / weight_grams / manufacturer / model", "Optional."],
  ["attr.<detail>", "Details some categories require, e.g. attr.side. Separate several values with semicolons."],
];

async function Import() {
  await requireVendorPage("/vendor/products/import", { approved: true });
  const categories = await asService((sql) =>
    sql.query<{ slug: string; name: string; parent: string | null }>(
      `select c.slug, c.name, p.name parent from categories c left join categories p on p.id = c.parent_id
       where c.is_active order by coalesce(p.name, c.name), p.name nulls first, c.name`,
    ),
  );
  return (
    <div className="grid gap-6">
      <Card>
        <ol className="grid list-decimal gap-2 pl-5 text-[0.95rem]">
          <li><Link href="/vendor/products/import/template" className="font-semibold text-accent hover:underline">Download the template</Link> and open it in Excel or Google Sheets.</li>
          <li>Add one product per row, with your own prices in KES. Save it as CSV.</li>
          <li>Upload it below. Every row becomes a draft; rows with problems are listed so you can fix and re-upload just those.</li>
          <li>Open each draft to add photos, then submit it for approval.</li>
        </ol>
      </Card>
      <Card>
        <ActionForm action={importAction} submit="Import products">
          <Input label="Products file (CSV)" name="file" type="file" accept=".csv,text/csv" required hint="Up to 300 products and 2 MB per file." />
        </ActionForm>
      </Card>
      <Card>
        <h2 className="font-semibold">Columns</h2>
        <dl className="mt-3 grid gap-2 text-[0.93rem] sm:grid-cols-[minmax(0,14rem)_1fr]">
          {COLUMNS.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-[0.85rem]">{k}</dt>
              <dd className="text-ink-muted">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card>
        <h2 className="font-semibold">Category codes</h2>
        <table className="mt-3 w-full text-left text-[0.93rem]">
          <thead className="text-ink-muted"><tr><th className="py-1.5 pr-4 font-medium">Code</th><th className="py-1.5 font-medium">Category</th></tr></thead>
          <tbody>
            {categories.map((c) => (
              <tr key={c.slug} className="border-t border-rule">
                <td className="py-1.5 pr-4 font-mono text-[0.85rem]">{c.slug}</td>
                <td className="py-1.5">{c.parent ? `${c.parent} › ${c.name}` : c.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export default function ImportPage() {
  return <><PageTitle>Import products</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Import /></Suspense></>;
}
