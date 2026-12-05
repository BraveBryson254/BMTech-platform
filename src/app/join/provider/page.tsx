import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/components/app/Panel";
import { Container } from "@/components/design-system";
import { ActionForm, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { LicenceFields } from "@/components/provider/LicenceFields";
import { getViewer } from "@/server/auth/session";
import { asService } from "@/server/db";
import { applyProviderAction } from "../../provider/actions";

export const metadata: Metadata = { title: "Join as a provider", description: "Offer physiotherapy, orthotic and prosthetic care, rehabilitation, technical and professional services through BMTech." };

async function Application() {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <Card>
        <p>Create an account or sign in to apply.</p>
        <div className="mt-4 flex gap-3">
          <Link href="/register?next=/join/provider" className="inline-flex min-h-12 items-center rounded-full bg-accent px-6 font-semibold text-accent-ink">Create an account</Link>
          <Link href="/login?next=/join/provider" className="inline-flex min-h-12 items-center rounded-full border border-rule px-6 font-semibold">Sign in</Link>
        </div>
      </Card>
    );
  }
  if (viewer.providerIds.length) return <Card><p>You already have a provider profile. <Link href="/provider" className="underline">Go to your dashboard</Link>.</p></Card>;
  const professions = await asService((sql) => sql.query<{ id: string; name: string; licence_required: boolean | null; regulator_name: string | null }>(
    "select p.id, p.name, r.licence_required, r.regulator_name from professions p left join licence_rules r on r.profession_id = p.id and r.country = 'KE' order by p.group_kind, p.name"));
  return (
    <ActionForm action={applyProviderAction} submit="Submit for verification" encType="multipart/form-data">
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="I am" name="kind" options={[{ value: "individual", label: "An individual professional" }, { value: "organisation", label: "An organisation" }]} />
        <Select label="Organisation type" name="orgType" optional options={[{ value: "", label: "Not an organisation" }, { value: "clinic", label: "Clinic" }, { value: "hospital", label: "Hospital" }, { value: "rehabilitation_centre", label: "Rehabilitation centre" }, { value: "practice", label: "Practice" }, { value: "company", label: "Company" }, { value: "other", label: "Other" }]} />
        <Input label="Name shown to customers" name="displayName" required />
        <Input label="Legal name" name="legalName" hint="As on your licence or registration" required />
        <Input label="Professional title" name="professionalTitle" optional />
        <Select label="Profession" name="professionId" placeholder="Choose" required
          options={professions.map((p) => ({ value: p.id, label: p.licence_required ? `${p.name} (licence required)` : p.name }))} />
        <Input label="Email" name="email" type="email" defaultValue={viewer.email} required />
        <Input label="Phone" name="phone" type="tel" required />
        <input type="hidden" name="country" value="KE" />
        <Input label="Town or city" name="city" required />
        <Input label="Area" name="area" optional />
        <Input label="Business registration number" name="registrationNumber" optional hint="Organisations" />
      </div>
      <TextArea label="About you" name="bio" rows={5} hint="Experience, specialities and who you help. Shown on your public profile." required />
      <fieldset className="grid gap-3 rounded-[var(--radius-m)] border border-rule p-4">
        <legend className="px-1 font-medium">Licence</legend>
        <p className="text-[0.88rem] text-ink-muted">Required for regulated professions. BMTech checks it against the regulator before your profile goes live; uploading it doesn’t make it verified.</p>
        <LicenceFields optional />
      </fieldset>
      <fieldset className="grid gap-3 rounded-[var(--radius-m)] border border-rule p-4">
        <legend className="px-1 font-medium">Main qualification <span className="font-normal text-ink-muted">(optional)</span></legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Title" name="qualificationTitle" optional />
          <Input label="Institution" name="qualificationInstitution" optional />
          <Input label="Year" name="qualificationYear" inputMode="numeric" optional />
        </div>
        <Input label="Certificate" name="qualificationDocument" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" optional />
      </fieldset>
      <p className="text-[0.85rem] text-ink-muted">Providers don’t pay the vendor subscription. Licences are rechecked at expiry; regulated services are hidden automatically if a licence lapses.</p>
    </ActionForm>
  );
}

export default function JoinProviderPage() {
  return (
    <Container className="max-w-[820px] pb-24 pt-12">
      <h1 className="font-display text-[length:var(--text-step-3)] font-semibold tracking-[-0.02em]">Join as a provider</h1>
      <p className="mb-8 mt-2 text-ink-muted">Offer assessments, fittings, therapy and professional services to customers across Kenya, with bookings and payments handled for you.</p>
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Application /></Suspense>
    </Container>
  );
}
