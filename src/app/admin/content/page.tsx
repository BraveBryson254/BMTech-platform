import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, Input, Select } from "@/components/forms/ActionForm";
import { fmtDate } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { bannerAction, bannerActiveAction, featureAction, unfeatureAction } from "../actions";

export const metadata: Metadata = { title: "Banners & featured · Admin", robots: { index: false } };

const KINDS = [{ value: "product", label: "Product" }, { value: "store", label: "Store" }, { value: "provider", label: "Provider" }, { value: "service", label: "Service" }];

async function Content() {
  await requireAdminPage("/admin/content", "content.manage");
  const { banners, featured } = await asService(async (sql) => ({
    banners: await sql.query<{ id: string; title: string; subtitle: string | null; link: string; sort: number; is_active: boolean; starts_at: Date | null; ends_at: Date | null; image_file_id: string | null }>(
      "select id, title, subtitle, link, sort, is_active, starts_at, ends_at, image_file_id from banners order by is_active desc, sort"),
    featured: await sql.query<{ kind: string; ref_id: string; sort: number; name: string | null; live: boolean }>(
      `select f.kind, f.ref_id, f.sort,
              coalesce(p.name, st.name, pr.display_name, s.name) name,
              coalesce(app.product_visible(p), app.vendor_can_sell(st.vendor_id), app.provider_listable(pr.id), app.service_visible(s), false) live
         from featured_items f
         left join products p on f.kind = 'product' and p.id = f.ref_id
         left join stores st on f.kind = 'store' and st.vendor_id = f.ref_id
         left join providers pr on f.kind = 'provider' and pr.id = f.ref_id
         left join services s on f.kind = 'service' and s.id = f.ref_id
        order by f.kind, f.sort`),
  }));
  const now = new Date();
  const showing = (b: (typeof banners)[number]) => b.is_active && (!b.starts_at || b.starts_at <= now) && (!b.ends_at || b.ends_at > now);
  return (
    <div className="grid gap-12">
      <section>
        <h2 className="mb-1 font-semibold">Homepage banners</h2>
        <p className="mb-4 text-[0.9rem] text-ink-muted">Up to three showing banners appear on the homepage, in order.</p>
        <div className="grid gap-3">
          {banners.length === 0 && <Card><p className="text-ink-muted">No banners. The homepage shows none until you add one.</p></Card>}
          {banners.map((b) => (
            <details key={b.id} className="rounded-[var(--radius-s)] border border-rule bg-surface-raised px-4 py-3">
              <summary className="flex cursor-pointer flex-wrap items-center gap-3">
                <span className="font-medium">{b.title}</span><span className="text-[0.85rem] text-ink-muted">{b.link}</span>
                <Status value={showing(b) ? "showing" : b.is_active ? "scheduled" : "hidden"} />
              </summary>
              <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_200px]">
                <ActionForm action={bannerAction} submit="Save banner" encType="multipart/form-data"><BannerFields b={b} /></ActionForm>
                <ActionForm action={bannerActiveAction} submit={b.is_active ? "Hide" : "Show"} submitVariant="secondary">
                  <input type="hidden" name="bannerId" value={b.id} /><input type="hidden" name="active" value={b.is_active ? "0" : "1"} />
                </ActionForm>
              </div>
            </details>
          ))}
        </div>
        <details className="mt-4">
          <summary className="cursor-pointer font-medium">Add a banner</summary>
          <ActionForm action={bannerAction} submit="Add banner" encType="multipart/form-data" className="mt-4 max-w-2xl"><BannerFields /></ActionForm>
        </details>
      </section>

      <section>
        <h2 className="mb-1 font-semibold">Featured</h2>
        <p className="mb-4 text-[0.9rem] text-ink-muted">Only live items can be featured. An item that stops being live (unpublished, subscription lapsed, licence expired) drops off the site automatically.</p>
        <Table head={["Type", "Item", "Order", "Live", ""]} empty="Nothing featured."
          rows={featured.map((f) => [f.kind, f.name ?? "Removed item", f.sort, f.live ? "Yes" : "No",
            <ActionForm key="x" action={unfeatureAction} submit="Remove" submitVariant="secondary"><input type="hidden" name="kind" value={f.kind} /><input type="hidden" name="refId" value={f.ref_id} /></ActionForm>])} />
        <ActionForm action={featureAction} submit="Feature" className="mt-4 max-w-2xl">
          <div className="grid gap-4 sm:grid-cols-[160px_1fr_100px]">
            <Select label="Type" name="kind" options={KINDS} />
            <Input label="Page address or slug" name="ref" placeholder="/p/knee-brace or knee-brace" required />
            <Input label="Order" name="sort" inputMode="numeric" defaultValue="0" />
          </div>
        </ActionForm>
      </section>
    </div>
  );
}

function BannerFields({ b }: { b?: { id: string; title: string; subtitle: string | null; link: string; sort: number; starts_at: Date | null; ends_at: Date | null } }) {
  const local = (d: Date | null) => (d ? new Date(d.getTime() + 3 * 3600e3).toISOString().slice(0, 16) : "");
  return (
    <>
      {b && <input type="hidden" name="bannerId" value={b.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Title" name="title" defaultValue={b?.title} required />
        <Input label="Subtitle" name="subtitle" defaultValue={b?.subtitle ?? ""} optional />
        <Input label="Link" name="link" defaultValue={b?.link} placeholder="/shop or https://…" required />
        <Input label="Order" name="sort" inputMode="numeric" defaultValue={String(b?.sort ?? 0)} />
        <Input label="Show from (Nairobi time)" name="startsAt" type="datetime-local" defaultValue={local(b?.starts_at ?? null)} optional />
        <Input label="Show until" name="endsAt" type="datetime-local" defaultValue={local(b?.ends_at ?? null)} optional />
      </div>
      <Input label="Image" name="image" type="file" accept="image/png,image/jpeg,image/webp" optional hint={b ? "Leave empty to keep the current image" : "At least 400 × 400; cropped to a wide banner"} />
      {b && <p className="text-[0.8rem] text-ink-muted">Last shown window: {b.starts_at ? fmtDate(b.starts_at) : "any time"} to {b.ends_at ? fmtDate(b.ends_at) : "no end"}</p>}
    </>
  );
}

export default function ContentPage() {
  return <><PageTitle>Banners & featured</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Content /></Suspense></>;
}
