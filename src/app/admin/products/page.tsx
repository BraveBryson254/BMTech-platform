import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm } from "@/components/forms/ActionForm";
import { SelectAll } from "@/components/forms/SelectAll";
import { fmtDateTime } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { bulkApproveAction } from "../actions";

export const metadata: Metadata = { title: "Product approvals · Admin", robots: { index: false } };
type Props = { searchParams: Promise<{ status?: string; vendor?: string }> };

async function List({ searchParams }: Props) {
  await requireAdminPage("/admin/products", "products.moderate");
  const sp = await searchParams;
  const status = ["pending", "approved", "changes_requested", "rejected", "draft"].includes(sp.status ?? "") ? sp.status! : sp.vendor ? null : "pending";
  const vendor = sp.vendor && /^[0-9a-f-]{36}$/.test(sp.vendor) ? sp.vendor : null;
  const rows = await asService((sql) => sql.query<{ id: string; name: string; vendor: string; category: string; approval_status: string; publication_status: string; updated_at: Date }>(
    `select p.id, p.name, v.trading_name vendor, c.name category, p.approval_status, p.publication_status, p.updated_at
       from products p join vendors v on v.id = p.vendor_id join categories c on c.id = p.category_id
      where ($1::text is null or p.approval_status = $1) and ($2::uuid is null or p.vendor_id = $2)
      order by p.updated_at asc limit 200`, [status, vendor]));
  return (
    <>
      <nav aria-label="Filter" className="mb-4 flex flex-wrap gap-2 text-[0.88rem]">
        {["pending", "changes_requested", "approved", "rejected"].map((f) => <Link key={f} href={`/admin/products?status=${f}`} className={`rounded-full border px-3 py-1 ${status === f ? "border-accent" : "border-rule"}`}>{f.replace(/_/g, " ")}</Link>)}
      </nav>
      {status === "pending" && rows.length > 0 ? (
        <ActionForm action={bulkApproveAction} submit="Approve ticked">
          <p className="-mb-2 flex flex-wrap items-center justify-between gap-2 text-[0.88rem] text-ink-muted"><SelectAll />Open a product to request changes or reject it; those need a note for the vendor.</p>
          <Table head={["", "Product", "Vendor", "Category", "Approval", "Shop", "Updated"]} empty="Nothing waiting."
            rows={rows.map((p) => [<input key="c" type="checkbox" name="ids" value={p.id} aria-label={`Select ${p.name}`} className="size-4 accent-[var(--accent)]" />,
              <Link key="n" href={`/admin/products/${p.id}`} className="font-semibold hover:underline">{p.name}</Link>, p.vendor, p.category,
              <Status key="a" value={p.approval_status} />, <Status key="p" value={p.publication_status} />, fmtDateTime(p.updated_at)])} />
        </ActionForm>
      ) : (
        <Table head={["Product", "Vendor", "Category", "Approval", "Shop", "Updated"]} empty="Nothing waiting."
          rows={rows.map((p) => [<Link key="n" href={`/admin/products/${p.id}`} className="font-semibold hover:underline">{p.name}</Link>, p.vendor, p.category,
            <Status key="a" value={p.approval_status} />, <Status key="p" value={p.publication_status} />, fmtDateTime(p.updated_at)])} />
      )}
    </>
  );
}

export default function ProductsAdmin(props: Props) {
  return <><PageTitle sub="Oldest first. Check claims, category, photos and that healthcare items say when fitting is needed.">Product approvals</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List {...props} /></Suspense></>;
}
