import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { DecisionForm } from "@/components/app/DecisionForm";
import { imageUrl, money } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { attributesFor } from "@/server/catalogue/queries";
import { asService, one } from "@/server/db";
import { productDecisionAction } from "../../actions";

export const metadata: Metadata = { title: "Product review · Admin", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

async function Review({ params }: Props) {
  const { id } = await params;
  await requireAdminPage(`/admin/products/${id}`, "products.moderate");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await asService(async (sql) => {
    const p = await one<{ id: string; name: string; slug: string; sku: string; short_description: string; description: string; selling_mode: string; requires_fitting: boolean; approval_status: string; publication_status: string; approval_note: string | null; category_id: string; category: string; vendor: string; vendor_id: string; currency: string; attributes: Record<string, unknown>; specifications: { label: string; value: string }[]; manufacturer: string | null; model: string | null }>(
      sql, "select p.*, c.name category, v.trading_name vendor from products p join categories c on c.id = p.category_id join vendors v on v.id = p.vendor_id where p.id = $1", [id]);
    if (!p) return null;
    return {
      p,
      attrs: await attributesFor(sql, p.category_id),
      images: await sql.query<{ file_id: string; alt: string }>("select file_id, alt from product_images where product_id = $1 and moderation = 'approved' order by is_primary desc, sort", [id]),
      variants: await sql.query<{ name: string; sku: string; price_minor: number | null; compare_at_minor: number | null; stock: number; track_stock: boolean; is_active: boolean }>("select name, sku, price_minor, compare_at_minor, stock, track_stock, is_active from product_variants where product_id = $1", [id]),
    };
  });
  if (!d) notFound();
  const { p } = d;
  const options = p.approval_status === "pending"
    ? [{ value: "approve", label: "Approve" }, { value: "request_changes", label: "Ask for changes", needsReason: true }, { value: "reject", label: "Reject", needsReason: true }]
    : p.publication_status === "published" ? [{ value: "take_down", label: "Unpublish (take down)", needsReason: true }] : [];
  return (
    <>
      <PageTitle sub={<span className="flex flex-wrap items-center gap-2"><Status value={p.approval_status} /><Status value={p.publication_status} /> <Link href={`/admin/vendors/${p.vendor_id}`} className="underline">{p.vendor}</Link></span>}>{p.name}</PageTitle>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <Card>
            <ul className="mb-4 flex flex-wrap gap-2">{d.images.map((i) => <li key={i.file_id}><a href={imageUrl(i.file_id, 1200)!} target="_blank" rel="noopener"><img src={imageUrl(i.file_id, 320)!} alt={i.alt} className="size-28 rounded bg-white object-contain" /></a></li>)}</ul>
            <dl className="grid gap-2 text-[0.93rem]">
              {[["Category", p.category], ["SKU", p.sku], ["Selling", p.selling_mode], ["Needs fitting", p.requires_fitting ? "Yes" : "No"], ["Manufacturer", p.manufacturer], ["Model", p.model],
                ...d.attrs.map((a) => [a.label, p.attributes[a.key] == null ? null : Array.isArray(p.attributes[a.key]) ? (p.attributes[a.key] as string[]).join(", ") : String(p.attributes[a.key])]),
                ...p.specifications.map((s) => [s.label, s.value])].map(([k, v]) => <div key={k} className="grid grid-cols-[11rem_1fr] gap-3"><dt className="text-ink-muted">{k}</dt><dd>{v || "—"}</dd></div>)}
            </dl>
          </Card>
          <Card><p className="font-semibold">{p.short_description}</p><p className="mt-3 whitespace-pre-line text-[0.93rem] text-ink-muted">{p.description}</p></Card>
          <Table head={["Option", "Price", "Stock", "Active"]} empty="No options."
            rows={d.variants.map((v) => [`${v.name} (${v.sku})`, v.price_minor != null ? `${money(v.price_minor, p.currency)}${v.compare_at_minor ? ` (was ${money(v.compare_at_minor, p.currency)})` : ""}` : "Quotation", v.track_stock ? v.stock : "To order", v.is_active ? "Yes" : "No"])} />
        </div>
        <Card className="self-start">
          {p.approval_note && <p className="mb-4 text-[0.9rem] text-ink-muted">Last note: {p.approval_note}</p>}
          {options.length ? <DecisionForm action={productDecisionAction} hidden={{ productId: p.id }} options={options} reasonName="note" reasonLabel="Note to the vendor" /> : <p className="text-ink-muted">Nothing to decide right now.</p>}
        </Card>
      </div>
    </>
  );
}

export default function ProductReviewPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Review {...props} /></Suspense>;
}
