import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { DecisionForm } from "@/components/app/DecisionForm";
import { fmtDateTime, money } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { serviceModerationAction } from "../../provider/actions";

export const metadata: Metadata = { title: "Service approvals · Admin", robots: { index: false } };

async function Queue() {
  await requireAdminPage("/admin/services", "services.moderate");
  const rows = await asService((sql) => sql.query<{ id: string; name: string; description: string; price_mode: string; price_minor: number | null; currency: string; duration_minutes: number; delivery_modes: string[]; regulated: boolean; updated_at: Date; provider_id: string; provider: string; provider_status: string; category: string }>(
    `select s.id, s.name, s.description, s.price_mode, s.price_minor, s.currency, s.duration_minutes, s.delivery_modes, s.regulated, s.updated_at,
            p.id provider_id, p.display_name provider, p.verification_status provider_status, c.name category
       from services s join providers p on p.id = s.provider_id join service_categories c on c.id = s.category_id
      where s.approval_status = 'pending' order by s.updated_at limit 100`));
  if (!rows.length) return <Card><p className="text-ink-muted">No services waiting for review.</p></Card>;
  return (
    <div className="grid gap-4">
      {rows.map((s) => (
        <Card key={s.id}>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div>
              <p className="text-[0.85rem] text-ink-muted">{s.category} · {fmtDateTime(s.updated_at)}</p>
              <h2 className="mt-1 font-semibold">{s.name}</h2>
              <p className="mt-1 text-[0.9rem]">By <Link href={`/admin/providers/${s.provider_id}`} className="underline">{s.provider}</Link> <Status value={s.provider_status} /></p>
              <p className="mt-3 whitespace-pre-line text-[0.92rem]">{s.description}</p>
              <p className="mt-3 text-[0.88rem] text-ink-muted">{s.price_mode === "quote" ? "Price on request" : money(s.price_minor, s.currency)} · {s.duration_minutes} min · {s.delivery_modes.join(", ")}{s.regulated && " · regulated: needs a current verified licence to show"}</p>
            </div>
            <DecisionForm action={serviceModerationAction} hidden={{ serviceId: s.id }} reasonName="note" options={[{ value: "approve", label: "Approve" }, { value: "reject", label: "Send back", needsReason: true }]} />
          </div>
        </Card>
      ))}
    </div>
  );
}

export default function AdminServicesPage() {
  return <><PageTitle sub="Check the description is accurate, the category fits the profession, and claims are supportable.">Service approvals</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Queue /></Suspense></>;
}
