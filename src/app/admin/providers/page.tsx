import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input } from "@/components/forms/ActionForm";
import { fmtDate } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { licenceRuleAction } from "../../provider/actions";

export const metadata: Metadata = { title: "Provider verification · Admin", robots: { index: false } };
type Props = { searchParams: Promise<{ status?: string }> };
const FILTERS = [["queue", "Needs action"], ["verified", "Verified"], ["licence_expired", "Licence expired"], ["suspended", "Suspended"], ["rejected", "Rejected"], ["all", "All"]];

async function Queue({ searchParams }: Props) {
  await requireAdminPage("/admin/providers", "providers.verify");
  const status = (await searchParams).status ?? "queue";
  const { rows, rules } = await asService(async (sql) => ({
    rows: await sql.query<{ id: string; display_name: string; profession: string; city: string; verification_status: string; created_at: Date; pending_licences: number }>(
      `select p.id, p.display_name, pr.name profession, p.city, p.verification_status, p.created_at,
              (select count(*)::int from licences l where l.provider_id = p.id and l.status in ('submitted', 'under_review')) pending_licences
         from providers p join professions pr on pr.id = p.profession_id
        where case $1 when 'all' then true
                      when 'queue' then p.verification_status in ('pending_verification', 'under_review', 'renewal_pending')
                        or exists (select 1 from licences l where l.provider_id = p.id and l.status in ('submitted', 'under_review'))
                      else p.verification_status = $1 end
        order by p.created_at limit 200`, [status]),
    rules: await sql.query<{ profession_id: string; profession: string; licence_required: boolean; regulator_name: string | null; renewal_months: number | null; needs_review: boolean; updated_at: Date }>(
      `select pr.id profession_id, pr.name profession, coalesce(r.licence_required, false) licence_required, r.regulator_name, r.renewal_months, coalesce(r.needs_review, true) needs_review, r.updated_at
         from professions pr left join licence_rules r on r.profession_id = pr.id and r.country = 'KE' order by coalesce(r.needs_review, true) desc, pr.name`),
  }));
  return (
    <>
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Filter">
        {FILTERS.map(([v, l]) => <Link key={v} href={`/admin/providers?status=${v}`} aria-current={v === status ? "page" : undefined} className="rounded-full border border-rule px-3 py-1 text-[0.88rem] aria-[current=page]:border-accent aria-[current=page]:bg-surface">{l}</Link>)}
      </nav>
      <Table head={["Provider", "Profession", "Town", "Status", "Licences to check", "Applied"]} empty="Nothing here."
        rows={rows.map((p) => [<Link key="n" href={`/admin/providers/${p.id}`} className="font-semibold hover:underline">{p.display_name}</Link>, p.profession, p.city, <Status key="s" value={p.verification_status} />, p.pending_licences || "", fmtDate(p.created_at)])} />

      <h2 className="mb-2 mt-12 font-semibold">Licence rules (Kenya)</h2>
      <p className="mb-4 max-w-3xl text-[0.9rem] text-ink-muted">Rules seeded from research are marked “Needs confirming”. Licences and providers in that profession can’t be verified until you confirm the rule against the regulator’s own source.</p>
      <div className="grid gap-3">
        {rules.map((r) => (
          <details key={r.profession_id} className="rounded-[var(--radius-s)] border border-rule bg-surface-raised px-4 py-3">
            <summary className="flex cursor-pointer flex-wrap items-center gap-3">
              <span className="font-medium">{r.profession}</span>
              <span className="text-[0.88rem] text-ink-muted">{r.licence_required ? `Licence from ${r.regulator_name}` : "No licence required"}</span>
              {r.needs_review ? <Status value="needs_confirming" /> : <span className="text-[0.8rem] text-ink-muted">Confirmed {r.updated_at ? fmtDate(r.updated_at) : ""}</span>}
            </summary>
            <ActionForm action={licenceRuleAction} submit="Confirm rule" className="mt-4 max-w-xl">
              <input type="hidden" name="professionId" value={r.profession_id} /><input type="hidden" name="country" value="KE" />
              <Checkbox name="licenceRequired" label="A licence is required to practise" defaultChecked={r.licence_required} />
              <Input label="Regulator" name="regulatorName" defaultValue={r.regulator_name ?? ""} optional hint="Required when a licence is needed" />
              <Input label="Renewal period (months)" name="renewalMonths" inputMode="numeric" defaultValue={r.renewal_months ? String(r.renewal_months) : ""} optional />
            </ActionForm>
          </details>
        ))}
      </div>
    </>
  );
}

export default function AdminProvidersPage(props: Props) {
  return <><PageTitle>Provider verification</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Queue {...props} /></Suspense></>;
}
