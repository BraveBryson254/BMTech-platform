import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { DecisionForm } from "@/components/app/DecisionForm";
import { ActionForm, Input, TextArea } from "@/components/forms/ActionForm";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService, one } from "@/server/db";
import { licenceDecisionAction, providerDecisionAction } from "../../../provider/actions";

export const metadata: Metadata = { title: "Provider review · Admin", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

const OPTIONS: Record<string, { value: string; label: string; needsReason?: boolean }[]> = {
  unverified: [{ value: "verify", label: "Verify" }, { value: "reject", label: "Decline", needsReason: true }],
  pending_verification: [{ value: "verify", label: "Verify" }, { value: "reject", label: "Decline", needsReason: true }],
  under_review: [{ value: "verify", label: "Verify" }, { value: "reject", label: "Decline", needsReason: true }],
  verified: [{ value: "suspend", label: "Suspend", needsReason: true }],
  renewal_pending: [{ value: "suspend", label: "Suspend", needsReason: true }],
  licence_expired: [{ value: "suspend", label: "Suspend", needsReason: true }],
  suspended: [{ value: "reinstate", label: "Reinstate" }],
  rejected: [{ value: "reinstate", label: "Reinstate" }],
};

async function Review({ params }: Props) {
  const { id } = await params;
  await requireAdminPage(`/admin/providers/${id}`, "providers.verify");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const d = await asService(async (sql) => {
    const p = await one<{ id: string; slug: string; display_name: string; legal_name: string; kind: string; professional_title: string | null; profession: string; profession_id: string; email: string; phone: string; city: string; area: string | null; bio: string; registration_number: string | null; verification_status: string; status_reason: string | null; created_at: Date }>(
      sql, "select p.*, pr.name profession from providers p join professions pr on pr.id = p.profession_id where p.id = $1", [id]);
    if (!p) return null;
    return {
      p,
      rule: await one<{ licence_required: boolean; regulator_name: string | null; needs_review: boolean }>(sql, "select licence_required, regulator_name, needs_review from licence_rules where profession_id = $1 and country = 'KE'", [p.profession_id]),
      licences: await sql.query<{ id: string; regulator_name: string; registration_number: string; licence_number: string | null; specialty: string | null; issued_on: Date; expires_on: Date; status: string; document_file_id: string | null; evidence_file_id: string | null; verification_source: string | null; evidence_note: string | null; verified_at: Date | null; created_at: Date }>(
        "select id, regulator_name, registration_number, licence_number, specialty, issued_on, expires_on, status, document_file_id, evidence_file_id, verification_source, evidence_note, verified_at, created_at from licences where provider_id = $1 order by created_at desc", [id]),
      quals: await sql.query<{ title: string; institution: string; year_awarded: number | null; document_file_id: string | null }>("select title, institution, year_awarded, document_file_id from qualifications where provider_id = $1", [id]),
      history: await sql.query<{ subject_type: string; from_status: string | null; to_status: string; source: string | null; evidence: string | null; reason: string | null; created_at: Date; admin: string | null }>(
        `select v.subject_type, v.from_status, v.to_status, v.source, v.evidence, v.reason, v.created_at, u.email admin from verification_records v left join users u on u.id = v.admin_id
          where (v.subject_type = 'provider' and v.subject_id = $1) or (v.subject_type = 'licence' and v.subject_id in (select id from licences where provider_id = $1)) order by v.id desc limit 50`, [id]),
    };
  });
  if (!d) notFound();
  const { p } = d;
  const today = new Date(new Date().toDateString());
  return (
    <>
      <PageTitle sub={`${p.profession} · applied ${fmtDate(p.created_at)}`} actions={<Status value={p.verification_status} />}>{p.display_name}</PageTitle>
      <p className="mb-6 -mt-4"><Link href="/admin/providers" className="text-[0.9rem] text-ink-muted hover:text-ink">Back to the queue</Link></p>
      {d.rule?.needs_review !== false && <Card className="mb-6"><p className="text-[#f6c77e]">The licence rule for {p.profession} isn’t confirmed yet. Confirm it on the queue page before verifying.</p></Card>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid h-fit gap-6">
          <Card>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[0.93rem]">
              <dt className="text-ink-muted">Legal name</dt><dd>{p.legal_name} ({p.kind})</dd>
              {p.professional_title && <><dt className="text-ink-muted">Title</dt><dd>{p.professional_title}</dd></>}
              <dt className="text-ink-muted">Contact</dt><dd>{p.email} · {p.phone}</dd>
              <dt className="text-ink-muted">Location</dt><dd>{[p.area, p.city].filter(Boolean).join(", ")}</dd>
              {p.registration_number && <><dt className="text-ink-muted">Business reg.</dt><dd>{p.registration_number}</dd></>}
              <dt className="text-ink-muted">Bio</dt><dd className="whitespace-pre-line">{p.bio}</dd>
              {p.status_reason && <><dt className="text-ink-muted">Last reason</dt><dd>{p.status_reason}</dd></>}
            </dl>
          </Card>

          <section>
            <h2 className="mb-1 font-semibold">Licences</h2>
            <p className="mb-3 text-[0.88rem] text-ink-muted">An uploaded certificate is a claim, not proof. Check the number with {d.rule?.regulator_name ?? "the regulator"} (register search, phone or email) and record what you found.</p>
            <div className="grid gap-4">
              {d.licences.length === 0 && <p className="text-ink-muted">No licence uploaded.</p>}
              {d.licences.map((l) => (
                <Card key={l.id}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{l.regulator_name} · {l.registration_number}{l.licence_number && ` · practising ${l.licence_number}`}</p><Status value={l.status} />
                  </div>
                  <p className="mt-1 text-[0.9rem] text-ink-muted">{l.specialty && `${l.specialty} · `}Issued {fmtDate(l.issued_on)} · expires {fmtDate(l.expires_on)}{l.expires_on < today && " (expired)"}</p>
                  <p className="mt-2 flex gap-4 text-[0.9rem]">
                    {l.document_file_id && <a href={`/files/${l.document_file_id}`} className="font-semibold hover:underline">Provider’s certificate</a>}
                    {l.evidence_file_id && <a href={`/files/${l.evidence_file_id}`} className="font-semibold hover:underline">Our evidence</a>}
                  </p>
                  {l.verification_source && <p className="mt-2 text-[0.88rem]">Checked via {l.verification_source}, {fmtDateTime(l.verified_at!)}: {l.evidence_note}</p>}
                  {["submitted", "under_review"].includes(l.status) && (
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <ActionForm action={licenceDecisionAction} submit="Verify licence" encType="multipart/form-data">
                        <input type="hidden" name="licenceId" value={l.id} /><input type="hidden" name="decision" value="verify" />
                        <Input label="Where you checked" name="source" placeholder="e.g. regulator’s online register" required />
                        <TextArea label="What you found" name="evidence" rows={3} hint="Name, number, status and expiry as shown by the regulator" required />
                        <Input label="Screenshot or letter" name="evidenceFile" type="file" accept="application/pdf,image/png,image/jpeg" optional />
                      </ActionForm>
                      <ActionForm action={licenceDecisionAction} submit="Reject licence" submitVariant="secondary">
                        <input type="hidden" name="licenceId" value={l.id} /><input type="hidden" name="decision" value="reject" />
                        <TextArea label="Reason (shown to the provider)" name="reason" rows={3} required />
                      </ActionForm>
                    </div>
                  )}
                  {l.status === "verified" && (
                    <details className="mt-4"><summary className="cursor-pointer text-[0.88rem] text-ink-muted">Revoke this licence</summary>
                      <ActionForm action={licenceDecisionAction} submit="Revoke and suspend provider" submitVariant="secondary" className="mt-3 max-w-lg">
                        <input type="hidden" name="licenceId" value={l.id} /><input type="hidden" name="decision" value="revoke" />
                        <TextArea label="Reason (shown to the provider, kept in the record)" name="reason" rows={2} required />
                      </ActionForm>
                    </details>
                  )}
                </Card>
              ))}
            </div>
          </section>

          {d.quals.length > 0 && (
            <section>
              <h2 className="mb-3 font-semibold">Qualifications</h2>
              <Table head={["Qualification", "Institution", "Year", ""]} empty="None." rows={d.quals.map((q) => [q.title, q.institution, q.year_awarded ?? "", q.document_file_id ? <a key="f" href={`/files/${q.document_file_id}`} className="hover:underline">Document</a> : ""])} />
            </section>
          )}

          <section>
            <h2 className="mb-3 font-semibold">Verification history</h2>
            <Table head={["When", "What", "Change", "Detail", "By"]} empty="No decisions yet."
              rows={d.history.map((h) => [fmtDateTime(h.created_at), h.subject_type, `${h.from_status ?? "—"} → ${h.to_status}`, <span key="d" className="block max-w-xs text-[0.85rem]">{[h.source, h.evidence, h.reason].filter(Boolean).join(" · ")}</span>, h.admin ?? "System"])} />
          </section>
        </div>
        <Card className="h-fit"><DecisionForm action={providerDecisionAction} hidden={{ providerId: p.id }} options={OPTIONS[p.verification_status] ?? []} /></Card>
      </div>
    </>
  );
}

export default function AdminProviderPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Review {...props} /></Suspense>;
}
