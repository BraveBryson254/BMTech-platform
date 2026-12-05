import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, Input } from "@/components/forms/ActionForm";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { saveBrandAction, toggleBrandAction } from "../catalogue/actions";

export const metadata: Metadata = { title: "Brands · Admin", robots: { index: false } };

async function Brands() {
  await requireAdminPage("/admin/brands", "catalogue.manage");
  const rows = await asService((sql) => sql.query<{ id: string; name: string; is_active: boolean; products: number }>(
    "select b.id, b.name, b.is_active, (select count(*)::int from products p where p.brand_id = b.id) products from brands b order by b.name"));
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Table head={["Brand", "Products", "Status", ""]} empty="No brands yet."
        rows={rows.map((b) => [b.name, b.products, <Status key="s" value={b.is_active ? "active" : "inactive"} />,
          <form key="t" action={toggleBrandAction}><input type="hidden" name="id" value={b.id} /><input type="hidden" name="active" value={b.is_active ? "0" : "1"} /><button className="text-[0.85rem] font-semibold hover:underline">{b.is_active ? "Deactivate" : "Activate"}</button></form>])} />
      <Card>
        <h2 className="mb-3 font-semibold">Add a brand</h2>
        <ActionForm action={saveBrandAction} submit="Add brand"><Input label="Brand name" name="name" required /></ActionForm>
      </Card>
    </div>
  );
}

export default function BrandsPage() {
  return <><PageTitle>Brands</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Brands /></Suspense></>;
}
