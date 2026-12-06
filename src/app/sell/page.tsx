import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card } from "@/components/app/Panel";
import { Container } from "@/components/design-system";
import { ActionForm, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { money } from "@/lib/format";
import { getViewer } from "@/server/auth/session";
import { asService, one } from "@/server/db";
import { getSetting } from "@/server/settings";
import { DOCUMENT_LABELS } from "@/server/vendors/onboarding";
import { applyAction } from "../vendor/actions";

export const metadata: Metadata = { title: "Sell on BMTech", description: "Apply to open a storefront on BMTech's marketplace for orthotics, prosthetics, mobility and medical equipment." };

async function Plan() {
  await connection(); // price comes from the database at request time, never baked into the build
  const plan = await asService((sql) => one<{ price_minor: number; currency: string }>(sql, "select price_minor, currency from commerce.subscription_plans where code = 'vendor-monthly' and is_active"));
  return plan ? <>{money(plan.price_minor, plan.currency)} a month, billed in Kenyan shillings at BMTech’s published exchange rate.</> : <>Pricing is being set.</>;
}

async function Application() {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <Card>
        <h2 className="font-semibold">Start your application</h2>
        <p className="mt-2 text-ink-muted">You need a BMTech account first. It takes a minute.</p>
        <div className="mt-4 flex gap-3">
          <Link href="/register?next=/sell" className="inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-accent-ink">Create an account</Link>
          <Link href="/login?next=/sell" className="inline-flex min-h-12 items-center rounded-full border border-rule px-6 font-semibold">Sign in</Link>
        </div>
      </Card>
    );
  }
  const { existing, docs, countries } = await asService(async (sql) => ({
    existing: await one<{ status: string; status_reason: string | null; seller_type: string; legal_name: string; trading_name: string; email: string; phone: string; country: string; address: { city?: string; area?: string; street?: string }; description: string; registration_number: string | null; tax_pin: string | null }>(
      sql, "select status, status_reason, seller_type, legal_name, trading_name, email, phone, country, address, description, registration_number, tax_pin from vendors where owner_user_id = $1", [viewer.id]),
    docs: await getSetting(sql, "verification.vendor_documents"),
    countries: await sql.query<{ code: string; name: string }>("select code, name from countries where is_active order by name"),
  }));
  if (existing && existing.status !== "changes_requested") {
    return (
      <Card>
        <h2 className="font-semibold">You already have a vendor account</h2>
        <Link href="/vendor" className="mt-3 inline-block font-semibold text-accent hover:underline">Go to your vendor dashboard</Link>
      </Card>
    );
  }
  const e = existing;
  const required = [...new Set([...docs.individual, ...docs.business])];
  return (
    <Card>
      <h2 className="mb-1 font-semibold">{e ? "Update your application" : "Vendor application"}</h2>
      {e?.status_reason && <p className="mb-4 rounded-[var(--radius-s)] border border-[#f2a93b] px-4 py-3 text-[0.93rem]">BMTech asked for changes: {e.status_reason}</p>}
      <ActionForm action={applyAction} submit={e ? "Resubmit application" : "Submit application"} encType="multipart/form-data">
        <Select label="Selling as" name="sellerType" defaultValue={e?.seller_type ?? "individual"} options={[{ value: "individual", label: "An individual" }, { value: "business", label: "A registered business" }]} />
        <Input label="Legal name" name="legalName" defaultValue={e?.legal_name} hint="As on your ID or business registration." required />
        <Input label="Store name" name="tradingName" defaultValue={e?.trading_name} hint="What shoppers see." required />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label="Business email" name="email" type="email" defaultValue={e?.email ?? viewer.email} required />
          <Input label="Business phone" name="phone" type="tel" defaultValue={e?.phone} required />
        </div>
        <Select label="Country" name="country" defaultValue={e?.country ?? "KE"} options={countries.map((c) => ({ value: c.code, label: c.name }))} />
        <div className="grid gap-5 sm:grid-cols-3">
          <Input label="Town or city" name="city" defaultValue={e?.address.city} required />
          <Input label="Area" name="area" defaultValue={e?.address.area ?? ""} optional />
          <Input label="Street / building" name="street" defaultValue={e?.address.street ?? ""} optional />
        </div>
        <TextArea label="What you sell" name="description" defaultValue={e?.description} hint="At least 30 characters: products, brands, experience, fitting services." required />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label="Business registration number" name="registrationNumber" defaultValue={e?.registration_number ?? ""} optional hint="Required for businesses." />
          <Input label="KRA PIN" name="taxPin" defaultValue={e?.tax_pin ?? ""} optional hint="Format A123456789B. BMTech checks the format only." />
        </div>
        <fieldset className="grid gap-4 rounded-[var(--radius-m)] border border-rule p-4">
          <legend className="px-1 font-semibold">Documents</legend>
          <p className="text-[0.9rem] text-ink-muted">PDF or photo, up to 4 MB in total. Stored encrypted and seen only by BMTech reviewers.{e && " Upload again only what BMTech asked you to change."}</p>
          {[...required, "tax", "other"].filter((k, i, a) => a.indexOf(k) === i).map((kind) => (
            <div key={kind} className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Input label={DOCUMENT_LABELS[kind]} name={`doc_${kind}`} type="file" accept="application/pdf,image/jpeg,image/png,image/webp"
                optional={!required.includes(kind) || !!e}
                hint={kind === "business_registration" ? "Businesses only." : kind === "identity" ? "Required for everyone." : undefined} />
              <Input label="Expires on" name={`expires_${kind}`} type="date" optional hint="If the document has an expiry date" />
            </div>
          ))}
        </fieldset>
      </ActionForm>
    </Card>
  );
}

export default function SellPage() {
  return (
    <Container className="grid gap-10 pb-24 pt-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <div className="grid content-start gap-5">
        <h1 className="font-display text-[length:var(--text-step-3)] font-semibold leading-tight tracking-[-0.02em]">Sell on BMTech</h1>
        <p className="text-ink-muted">Reach people looking for orthotic, prosthetic, mobility, rehabilitation and medical equipment across Kenya.</p>
        <ol className="grid gap-4 text-[0.95rem]">
          {[
            ["Apply", "Tell us about you or your business and upload your documents."],
            ["Get reviewed", "BMTech checks your documents. You'll hear back by notification and email."],
            ["Set up and subscribe", <Suspense key="p" fallback="Monthly subscription."><Plan /></Suspense>],
            ["List products", "Each listing is reviewed before it goes live. You set prices, stock and delivery."],
          ].map(([t, b], i) => (
            <li key={i} className="grid grid-cols-[2rem_1fr] gap-3">
              <span className="grid size-8 place-items-center rounded-full border border-rule text-[0.85rem] font-semibold">{i + 1}</span>
              <span><span className="block font-semibold">{t}</span><span className="text-ink-muted">{b}</span></span>
            </li>
          ))}
        </ol>
        <p className="text-[0.88rem] text-ink-muted">If a subscription lapses, your products are hidden after a grace period. Nothing is deleted; paying restores them.</p>
      </div>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Application /></Suspense>
    </Container>
  );
}
