import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, PageTitle } from "@/components/app/Panel";
import { ActionForm, Input, TextArea } from "@/components/forms/ActionForm";
import { imageUrl, toMajorInput } from "@/lib/format";
import { asService, one } from "@/server/db";
import { requireVendorPage } from "@/server/vendors/guard";
import { storeAction } from "../actions";

export const metadata: Metadata = { title: "Store settings", robots: { index: false } };

async function Form() {
  const { vendor } = await requireVendorPage("/vendor/store", { approved: true });
  const s = await asService((sql) => one<{ name: string; description: string; contact_email: string | null; contact_phone: string | null; return_policy: string | null; shipping_policy: string | null; delivery_fee_minor: number; logo_file_id: string | null; cover_file_id: string | null }>(
    sql, "select * from stores where vendor_id = $1", [vendor.id]));
  if (!s) return <p>Your store is created when your application is approved.</p>;
  return (
    <Card>
      <ActionForm action={storeAction} submit="Save store" encType="multipart/form-data">
        <Input label="Store name" name="name" defaultValue={s.name} required />
        <TextArea label="About the store" name="description" defaultValue={s.description} required />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label="Customer contact email" name="contactEmail" type="email" defaultValue={s.contact_email ?? ""} required />
          <Input label="Customer contact phone" name="contactPhone" type="tel" defaultValue={s.contact_phone ?? ""} required />
        </div>
        <Input label="Delivery fee per order (KES)" name="deliveryFee" inputMode="decimal" defaultValue={toMajorInput(s.delivery_fee_minor)} hint="Charged once per order from your store. 0 for free delivery." />
        <TextArea label="Delivery policy" name="shippingPolicy" defaultValue={s.shipping_policy ?? ""} optional />
        <TextArea label="Returns policy" name="returnPolicy" defaultValue={s.return_policy ?? ""} optional />
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="grid gap-2">{s.logo_file_id && <img src={imageUrl(s.logo_file_id, 320)!} alt="Current logo" className="size-24 rounded-[var(--radius-s)] bg-white object-contain" />}<Input label="Logo" name="logo" type="file" accept="image/jpeg,image/png,image/webp" optional /></div>
          <div className="grid gap-2">{s.cover_file_id && <img src={imageUrl(s.cover_file_id, 640)!} alt="Current cover" className="h-24 rounded-[var(--radius-s)] object-cover" />}<Input label="Cover image" name="cover" type="file" accept="image/jpeg,image/png,image/webp" optional /></div>
        </div>
      </ActionForm>
    </Card>
  );
}

export default function StoreSettings() {
  return <><PageTitle>Store settings</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Form /></Suspense></>;
}
