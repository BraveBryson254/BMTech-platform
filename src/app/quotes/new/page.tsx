import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/components/app/Panel";
import { Container } from "@/components/design-system";
import { ActionForm, Checkbox, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { getViewer } from "@/server/auth/session";
import { asUser, one } from "@/server/db";
import { categoryTree } from "@/server/catalogue/queries";
import { MAX_DOCUMENTS, MAX_VENDORS } from "@/server/quotes/quotes";
import { vendorChoices } from "@/server/quotes/queries";
import { requestQuoteAction } from "../actions";

export const metadata: Metadata = { title: "Request a quotation", description: "Ask verified BMTech vendors to price a custom orthosis, prosthesis, mobility aid or medical equipment." };
type Props = { searchParams: Promise<{ product?: string; category?: string }> };

async function RequestForm({ searchParams }: Props) {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <Card>
        <p>Sign in to request quotations. Your request and any health information stay private to you and the vendors you choose.</p>
        <div className="mt-4 flex gap-3">
          <Link href="/login?next=/quotes/new" className="inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-accent-ink">Sign in</Link>
          <Link href="/register?next=/quotes/new" className="inline-flex min-h-12 items-center rounded-full border border-rule px-6 font-semibold">Create an account</Link>
        </div>
      </Card>
    );
  }
  const { product: productId, category: categorySlug } = await searchParams;
  const product = productId && /^[0-9a-f-]{36}$/i.test(productId)
    ? await asUser(viewer.id, (sql) => one<{ id: string; name: string; store: string }>(sql, "select p.id, p.name, s.name store from products p join stores s on s.id = p.store_id where p.id = $1", [productId]))
    : null;
  const [tree, vendors] = await Promise.all([categoryTree(viewer.id), product ? Promise.resolve([]) : vendorChoices(viewer.id)]);
  const others = vendors.filter((v) => !viewer.vendorIds.includes(v.vendor_id));
  if (!product && !others.length) {
    return <Card><p>No vendors are taking quotation requests yet. Please check back soon, or contact BMTech directly.</p></Card>;
  }
  return (
    <ActionForm action={requestQuoteAction} submit="Send request" encType="multipart/form-data">
      {product ? (
        <Card><p>For <strong>{product.name}</strong> from {product.store}</p><input type="hidden" name="productId" value={product.id} /></Card>
      ) : (
        <>
          <Select label="Category" name="categoryId" placeholder="Choose a category" required
            defaultValue={tree.flatMap((c) => [c, ...c.children]).find((c) => c.slug === categorySlug)?.id ?? ""}
            options={tree.flatMap((c) => [{ value: c.id, label: c.name }, ...c.children.map((k) => ({ value: k.id, label: `— ${k.name}` }))])} />
          <fieldset className="grid gap-2">
            <legend className="mb-1 font-medium">Vendors to ask <span className="font-normal text-ink-muted">(up to {MAX_VENDORS})</span></legend>
            <div className="grid max-h-64 gap-1 overflow-y-auto rounded-[var(--radius-s)] border border-rule p-3 sm:grid-cols-2">
              {others.map((v) => (
                <label key={v.vendor_id} className="flex items-center gap-2 text-[0.95rem]"><input type="checkbox" name="vendorIds" value={v.vendor_id} className="accent-[var(--accent)]" />{v.name}</label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      <Input label="What do you need?" name="title" placeholder="e.g. Below-knee prosthesis socket replacement" required />
      <TextArea label="Requirements" name="requirements" rows={5} hint="Describe the device, use, any prescription details and timing. Don’t include ID numbers." required />
      <Select label="Preferred contact" name="preferredContact" options={[{ value: "phone", label: "Phone call" }, { value: "whatsapp", label: "WhatsApp" }, { value: "email", label: "Email" }]} />
      <details className="rounded-[var(--radius-m)] border border-rule p-4">
        <summary className="cursor-pointer font-medium">Add measurements or documents (optional)</summary>
        <div className="mt-4 grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Select label="Side" name="side" optional options={[{ value: "", label: "Not applicable" }, { value: "left", label: "Left" }, { value: "right", label: "Right" }, { value: "both", label: "Both" }]} />
            <Input label="Height (cm)" name="heightCm" inputMode="decimal" optional />
            <Input label="Weight (kg)" name="weightKg" inputMode="decimal" optional />
          </div>
          <TextArea label="Measurements and clinical notes" name="measurements" rows={3} optional />
          <Input label={`Prescription, scan or photos (up to ${MAX_DOCUMENTS})`} name="documents" type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" optional hint="PDF or image, up to 4 MB in total. Stored encrypted and deleted automatically after 180 days." />
          <Checkbox name="healthConsent" label="I agree to share these measurements and documents with the vendors I chose, only to prepare a quotation." />
        </div>
      </details>
    </ActionForm>
  );
}

export default function RequestQuotePage(props: Props) {
  return (
    <Container className="max-w-[760px] pb-24 pt-12">
      <h1 className="font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">Request a quotation</h1>
      <p className="mb-8 mt-2 text-ink-muted">Custom and fitted devices are priced after the vendor understands your needs. Compare the replies, ask questions, then accept and pay online.</p>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><RequestForm {...props} /></Suspense>
    </Container>
  );
}
