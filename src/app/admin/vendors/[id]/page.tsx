import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { DecisionForm } from "@/components/app/DecisionForm";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService, one } from "@/server/db";
import { DOCUMENT_LABELS } from "@/server/vendors/onboarding";
import { subaccountAction, vendorDecisionAction } from "../../actions";
import { ActionForm, Input } from "@/components/forms/ActionForm";

export const metadata: Metadata = { title: "Vendor review · Admin", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

const OPTIONS: Record<string, { value: string; label: string; needsReason?: boolean }[]> = {
  pending_review: [{ value: "approve", label: "Approve" }, { value: "request_changes", label: "Ask for changes", needsReason: true }, { value: "reject", label: "Decline", needsReason: true }],
  changes_requested: [{ value: "reject", label: "Decline", needsReason: true }],
  approved: [{ value: "suspend", label: "Suspend", needsReason: true }],
  suspended: [{ value: "reinstate", label: "Reinstate" }],
  rejected: [],
};

async function Review({ params }: Props) {
  const { id } = await params;
  const viewer = await requireAdminPage(`/admin/vendors/${id}`, "vendors.review");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await asService(async (sql) => {
    const v = await one<{ id: string; trading_name: string; legal_name: string; seller_type: string; email: string; phone: string; country: string; address: Record<string, string | null>; description: string; registration_number: string | null; tax_pin: string | null; status: string; status_reason: string | null; created_at: Date; owner_email: string }>(
      sql, "select v.*, u.email owner_email from vendors v join users u on u.id = v.owner_user_id where v.id = $1", [id]);
    if (!v) return null;
    return {
      v,
      docs: await sql.query<{ kind: string; file_id: string; created_at: Date; mime: string }>("select d.kind, d.file_id, d.created_at, f.mime from vendor_documents d join files f on f.id = d.file_id where d.vendor_id = $1 order by d.created_at desc", [id]),
      payout: await one<{ method: string; masked_number: string; code: string | null }>(sql, "select method, masked_number, paystack_subaccount_code code from vendor_payout_accounts where vendor_id = $1", [id]),
      history: await sql.query<{ action: string; reason: string | null; created_at: Date; actor: string | null }>(
        "select e.action, e.reason, e.created_at, u.email actor from audit.events e left join users u on u.id = e.actor_id where e.target_type = 'vendor' and e.target_id = $1 order by e.id desc limit 30", [id]),
    };
  });
  if (!d) notFound();
  const { v } = d;
  const rows: [string, string | null][] = [["Legal name", v.legal_name], ["Selling as", v.seller_type], ["Owner account", v.owner_email], ["Email", v.email], ["Phone", v.phone],
    ["Address", [v.address.street, v.address.area, v.address.city, v.country].filter(Boolean).join(", ")], ["Registration no.", v.registration_number], ["KRA PIN", v.tax_pin], ["Applied", fmtDate(v.created_at)]];
  return (
    <>
      <PageTitle sub={<Status value={v.status} />}>{v.trading_name}</PageTitle>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <Card>
            <dl className="grid gap-2 text-[0.93rem]">{rows.map(([k, val]) => <div key={k} className="grid grid-cols-[10rem_1fr] gap-3"><dt className="text-ink-muted">{k}</dt><dd>{val || "—"}</dd></div>)}</dl>
            <p className="mt-4 whitespace-pre-line text-[0.93rem]">{v.description}</p>
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">Documents</h2>
            <p className="mb-3 text-[0.88rem] text-ink-muted">Uploaded by the applicant and not independently verified. Opening one is logged.</p>
            <Table head={["Document", "Uploaded", ""]} empty="No documents."
              rows={d.docs.map((doc) => [DOCUMENT_LABELS[doc.kind] ?? doc.kind, fmtDateTime(doc.created_at), <a key="o" href={`/files/${doc.file_id}`} className="font-semibold hover:underline">Download ({doc.mime.split("/")[1]})</a>])} />
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">History</h2>
            <ul className="grid gap-2 text-[0.88rem]">{d.history.map((h, i) => <li key={i}><span className="text-ink-muted">{fmtDateTime(h.created_at)}</span> · <code>{h.action}</code>{h.actor && ` by ${h.actor}`}{h.reason && ` — ${h.reason}`}</li>)}</ul>
          </Card>
        </div>
        <Card className="self-start">
          {OPTIONS[v.status]?.length ? <DecisionForm action={vendorDecisionAction} hidden={{ vendorId: v.id }} options={OPTIONS[v.status]} /> : <p className="text-ink-muted">No decisions available for a {v.status.replace(/_/g, " ")} vendor.</p>}
          <Link href={`/admin/products?vendor=${v.id}`} className="mt-4 inline-block font-semibold text-accent hover:underline">Their products</Link>
          <div className="mt-6 border-t border-rule pt-4">
            <h2 className="mb-2 font-semibold">Payouts</h2>
            {d.payout ? (
              <>
                <p className="text-[0.9rem]">{d.payout.method === "mpesa" ? "M-Pesa" : "Bank"} {d.payout.masked_number}</p>
                <p className="mt-1 text-[0.85rem] text-ink-muted">Paystack subaccount: {d.payout.code ?? "none"}. Needed only for split payments; create it in the Paystack dashboard, then paste its code.</p>
                {viewer.permissions.has("finance.manage") && (
                  <ActionForm action={subaccountAction} submit="Save subaccount" submitVariant="secondary" className="mt-3">
                    <input type="hidden" name="vendorId" value={v.id} />
                    <Input label="Subaccount code" name="code" defaultValue={d.payout.code ?? ""} optional hint="ACCT_… — leave empty to remove" />
                  </ActionForm>
                )}
              </>
            ) : <p className="text-[0.9rem] text-ink-muted">No payout details yet.</p>}
          </div>
        </Card>
      </div>
    </>
  );
}

export default function VendorReviewPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Review {...props} /></Suspense>;
}
