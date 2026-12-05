import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle, Stat, Status, Table } from "@/components/app/Panel";
import { ActionForm } from "@/components/forms/ActionForm";
import { LicenceFields } from "@/components/provider/LicenceFields";
import { fmtDate } from "@/lib/format";
import { asService, one } from "@/server/db";
import { requireProviderPage } from "@/server/providers/queries";
import { renewalAction } from "./actions";

export const metadata: Metadata = { title: "Provider dashboard", robots: { index: false } };
type Props = { searchParams: Promise<{ applied?: string }> };

const STATUS_COPY: Record<string, string> = {
  pending_verification: "BMTech is checking your details and licence with the regulator. We’ll notify you.",
  under_review: "Your verification is in progress.",
  verified: "Your profile is live. Approved services can be booked.",
  rejected: "Your application wasn’t approved.",
  suspended: "Your profile is suspended. Contact BMTech.",
  licence_expired: "Your licence has expired, so your profile and services are hidden. Upload your renewed licence below.",
  renewal_pending: "Your renewed licence is waiting for verification. Regulated services stay hidden until it’s verified.",
};

async function Overview({ searchParams }: Props) {
  const { provider: p } = await requireProviderPage("/provider");
  const { licences, counts } = await asService(async (sql) => ({
    licences: await sql.query<{ id: string; regulator_name: string; registration_number: string; expires_on: Date; status: string; evidence_note: string | null }>(
      "select id, regulator_name, registration_number, expires_on, status, case when status = 'rejected' then evidence_note end evidence_note from licences where provider_id = $1 order by created_at desc", [p.id]),
    counts: (await one<{ services: number; live: number; upcoming: number; to_confirm: number }>(sql,
      `select (select count(*)::int from services where provider_id = $1) services,
              (select count(*)::int from services s where s.provider_id = $1 and app.service_visible(s)) live,
              (select count(*)::int from commerce.bookings where provider_id = $1 and status = 'confirmed' and lower(slot) > now()) upcoming,
              (select count(*)::int from commerce.bookings where provider_id = $1 and status = 'pending_confirmation') to_confirm`, [p.id]))!,
  }));
  const waiting = licences.some((l) => l.status === "submitted" || l.status === "under_review");
  return (
    <>
      <PageTitle sub={p.profession} actions={<Status value={p.verification_status} />}>{p.display_name}</PageTitle>
      {(await searchParams).applied && <p role="status" className="mb-6 rounded-[var(--radius-s)] border border-accent px-4 py-3">Application received.</p>}
      <Card className="mb-6"><p>{STATUS_COPY[p.verification_status] ?? ""}</p>{p.status_reason && <p className="mt-2 text-ink-muted">Reason: {p.status_reason}</p>}
        {p.listable && <p className="mt-2"><Link href={`/providers/${p.slug}`} className="underline">View your public profile</Link></p>}
        {["verified", "renewal_pending"].includes(p.verification_status) && !p.subscribed && (
          <p className="mt-2 text-[#f6c77e]">Your profile is verified but hidden until your subscription is paid. <Link href="/provider/subscription" className="underline">Pay the subscription</Link>.</p>
        )}</Card>
      <div className="mb-8 grid gap-3 sm:grid-cols-4">
        <Stat label="Services" value={counts.services} />
        <Stat label="Live now" value={counts.live} />
        <Stat label="To confirm" value={counts.to_confirm} />
        <Stat label="Upcoming" value={counts.upcoming} />
      </div>
      <h2 className="mb-3 font-semibold">Licences</h2>
      <p className="mb-3 text-[0.88rem] text-ink-muted">{p.licence_required ? `Your profession needs a current licence${p.regulator_name && !/to be confirmed/i.test(p.regulator_name) ? ` from ${p.regulator_name}` : ""}.` : "Your profession doesn’t need a licence in Kenya, according to BMTech’s current rules."}</p>
      <Table head={["Regulator", "Number", "Expires", "Status"]} empty="No licence uploaded."
        rows={licences.map((l) => [l.regulator_name, l.registration_number, fmtDate(l.expires_on), <span key="s"><Status value={l.status} />{l.evidence_note && <span className="block text-[0.8rem] text-ink-muted">{l.evidence_note}</span>}</span>])} />
      {p.licence_required && !waiting && !["rejected", "suspended"].includes(p.verification_status) && (
        <details className="mt-4">
          <summary className="cursor-pointer font-medium">Upload a renewed licence</summary>
          <ActionForm action={renewalAction} submit="Upload for verification" encType="multipart/form-data" className="mt-4"><LicenceFields regulator={p.regulator_name} /></ActionForm>
        </details>
      )}
    </>
  );
}

export default function ProviderHome(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Overview {...props} /></Suspense>;
}
