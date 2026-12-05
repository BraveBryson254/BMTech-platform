import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, Checkbox, Select, TextArea } from "@/components/forms/ActionForm";
import { fmtDateTime } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { can } from "@/server/auth/guards";
import { ESCALATE_TO, PRIORITIES, staffTicket, TOPICS } from "@/server/support";
import { escalateTicketAction, staffReplyAction, updateTicketAction } from "../../../account/support/actions";

export const metadata: Metadata = { title: "Ticket · Support desk", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

async function Ticket({ params }: Props) {
  const { id } = await params;
  const viewer = await requireAdminPage(`/admin/support/${id}`, "support.manage");
  const d = await staffTicket(id);
  if (!d) notFound();
  const { t, messages, staff, others } = d;
  const closed = t.status === "closed";
  return (
    <>
      <p className="mb-2 text-[0.9rem]"><Link href="/admin/support" className="text-ink-muted hover:underline">Support desk</Link></p>
      <PageTitle sub={`${t.number} · ${TOPICS[t.topic]}${t.ref_number ? ` · ${t.ref_number}` : ""} · opened ${fmtDateTime(t.created_at)}`}
        actions={<span className="flex gap-2"><Status value={t.priority} /><Status value={t.status} /></span>}>{t.subject}</PageTitle>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section>
          {t.escalation_reason && t.status === "escalated" && <Card className="mb-4"><p className="font-semibold">Escalated</p><p className="mt-1 text-[0.92rem]">{t.escalation_reason}</p></Card>}
          <ol className="mb-6 grid gap-3">
            {messages.map((m) => (
              <li key={m.id} className={`rounded-[var(--radius-m)] border p-4 ${m.internal ? "border-dashed border-[#f6c77e]/60" : m.is_staff ? "border-rule bg-surface" : "border-rule"}`}>
                <p className="text-[0.8rem] text-ink-muted">{m.internal ? "Internal note" : m.is_staff ? "Reply" : "Customer"} · {m.author} · {fmtDateTime(m.created_at)}</p>
                <p className="mt-1 whitespace-pre-line">{m.body}</p>
              </li>
            ))}
          </ol>
          <ActionForm action={staffReplyAction} submit="Send">
            <input type="hidden" name="ticketId" value={t.id} />
            <TextArea label={closed ? "Internal note" : "Reply or note"} name="body" rows={5} required maxLength={5000} />
            {closed ? <input type="hidden" name="internal" value="on" /> : <Checkbox label="Internal note (the customer won't see it)" name="internal" />}
          </ActionForm>
        </section>
        <aside className="grid content-start gap-4">
          <Card>
            <p className="font-semibold">{t.customer}</p>
            <p className="text-[0.9rem] text-ink-muted">{t.email}{t.phone && ` · ${t.phone}`}</p>
            {can(viewer, "customers.manage") && <Link href={`/admin/customers/${t.user_id}`} className="mt-2 inline-block text-[0.9rem] font-semibold hover:underline">Customer profile</Link>}
          </Card>
          <Card>
            <h2 className="font-semibold">Update</h2>
            <ActionForm action={updateTicketAction} submit="Save" className="mt-3">
              <input type="hidden" name="ticketId" value={t.id} />
              <Select label="Status" name="status" defaultValue={t.status === "escalated" ? "" : t.status} placeholder={t.status === "escalated" ? "Escalated (unchanged)" : undefined}
                options={["open", "in_progress", "awaiting_customer", "resolved", "closed"].map((s) => ({ value: s, label: label(s) }))} />
              <Select label="Priority" name="priority" defaultValue={t.priority} options={PRIORITIES.map((p) => ({ value: p, label: label(p) }))} />
              <Select label="Assigned to" name="assignee" defaultValue={t.assigned_to ?? "none"}
                options={[{ value: "none", label: "Nobody" }, ...staff.map((s) => ({ value: s.id, label: s.id === viewer.id ? `${s.full_name} (me)` : s.full_name }))]} />
              <TextArea label="Resolution (needed to resolve; the customer sees it)" name="resolution" rows={3} optional defaultValue={t.resolution ?? ""} />
            </ActionForm>
          </Card>
          {!["resolved", "closed"].includes(t.status) && (
            <Card>
              <h2 className="font-semibold">Escalate</h2>
              <p className="mt-1 text-[0.85rem] text-ink-muted">For refunds, disputes, verification or account action. The team is notified; you keep the conversation.</p>
              <ActionForm action={escalateTicketAction} submit="Escalate" submitVariant="secondary" className="mt-3">
                <input type="hidden" name="ticketId" value={t.id} />
                <Select label="To" name="to" required placeholder="Choose a team" options={Object.entries(ESCALATE_TO).map(([value, l]) => ({ value, label: l }))} />
                <TextArea label="Why" name="reason" rows={3} required minLength={10} />
              </ActionForm>
            </Card>
          )}
          {others.length > 0 && (
            <Card>
              <h2 className="font-semibold">Other requests from this customer</h2>
              <ul className="mt-2 grid gap-2 text-[0.9rem]">
                {others.map((o) => <li key={o.id}><Link href={`/admin/support/${o.id}`} className="hover:underline">{o.number}</Link> {o.subject} <Status value={o.status} /></li>)}
              </ul>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}

export default function TicketPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Ticket {...props} /></Suspense>;
}
