import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, TextArea } from "@/components/forms/ActionForm";
import { fmtDate, fmtDateTime, money } from "@/lib/format";
import { customerProfile } from "@/server/admin/customers";
import { requireAdminPage } from "@/server/admin/guard";
import { can } from "@/server/auth/guards";
import { customerNoteAction, customerStatusAction } from "../../../account/support/actions";

export const metadata: Metadata = { title: "Customer · Admin", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

async function Customer({ params }: Props) {
  const { id } = await params;
  const viewer = await requireAdminPage(`/admin/customers/${id}`, "customers.manage");
  const d = await customerProfile(id);
  if (!d) notFound();
  const { u } = d;
  const orders = can(viewer, "orders.manage");
  const support = can(viewer, "support.manage");
  return (
    <>
      <p className="mb-2 text-[0.9rem]"><Link href="/admin/customers" className="text-ink-muted hover:underline">Customers</Link></p>
      <PageTitle sub={`${u.email}${u.phone ? ` · ${u.phone}` : ""} · ${u.country} · joined ${fmtDate(u.created_at)}${u.is_admin ? " · has admin roles" : ""}`} actions={<Status value={u.status} />}>{u.full_name}</PageTitle>
      {u.status === "suspended" && (
        <Card className="mb-6"><p className="font-semibold">Suspended{u.changed_by && ` by ${u.changed_by}`}{u.status_changed_at && `, ${fmtDateTime(u.status_changed_at)}`}</p><p className="mt-1">{u.status_reason}</p></Card>
      )}
      {d.owns.length > 0 && (
        <p className="mb-6 text-[0.92rem]">Also: {d.owns.map((o, i) => <span key={o.id}>{i > 0 && ", "}{o.kind === "vendor" ? "vendor" : "provider"} <Link href={`/admin/${o.kind === "vendor" ? "vendors" : "providers"}/${o.id}`} className="font-semibold hover:underline">{o.name}</Link></span>)}</p>
      )}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-8">
          <section>
            <h2 className="mb-3 font-semibold">Orders</h2>
            <Table head={["Order", "Status", "Payment", "Total", "Placed"]} empty="No orders."
              rows={d.orders.map((o) => [orders ? <Link key="o" href={`/admin/orders/${o.id}`} className="font-semibold hover:underline">{o.number}</Link> : o.number,
                <Status key="s" value={o.status} />, <Status key="p" value={o.payment_status} />, money(o.total_minor, o.currency), fmtDate(o.created_at)])} />
          </section>
          <section>
            <h2 className="mb-3 font-semibold">Bookings</h2>
            <Table head={["Booking", "Service", "Status", "Payment", "Price", "When"]} empty="No bookings."
              rows={d.bookings.map((b) => [b.number, b.service, <Status key="s" value={b.status} />, <Status key="p" value={b.payment_status} />, money(b.price_minor, b.currency), fmtDateTime(b.starts)])} />
          </section>
          <section>
            <h2 className="mb-3 font-semibold">Quotation requests</h2>
            <Table head={["Request", "Status", "Sent"]} empty="No quotation requests."
              rows={d.quotes.map((q) => [orders ? <Link key="q" href="/admin/quotes" className="font-semibold hover:underline">{q.number}</Link> : q.number, <Status key="s" value={q.status} />, fmtDate(q.created_at)])} />
          </section>
          <section>
            <h2 className="mb-3 font-semibold">Support requests</h2>
            <Table head={["Ticket", "Subject", "Priority", "Status", "Opened"]} empty="No support requests."
              rows={d.tickets.map((t) => [support ? <Link key="t" href={`/admin/support/${t.id}`} className="font-semibold hover:underline">{t.number}</Link> : t.number, t.subject,
                <Status key="p" value={t.priority} />, <Status key="s" value={t.status} />, fmtDate(t.created_at)])} />
          </section>
          <section>
            <h2 className="mb-3 font-semibold">Account history</h2>
            <Table head={["When", "Action", "By", "Reason"]} empty="No admin actions on this account."
              rows={d.events.map((e) => [fmtDateTime(e.created_at), e.action.replace(/^customer\./, "").replace(/_/g, " "), e.actor ?? "System", e.reason ?? "—"])} />
          </section>
        </div>
        <aside className="grid content-start gap-4">
          <Card>
            <h2 className="font-semibold">{u.status === "suspended" ? "Reactivate" : "Suspend"}</h2>
            <p className="mt-1 text-[0.85rem] text-ink-muted">{u.status === "suspended" ? "They can sign in again; they get an email." : "Signs them out everywhere and blocks sign-in. Orders, bookings and history are kept."}</p>
            <ActionForm action={customerStatusAction} submit={u.status === "suspended" ? "Reactivate account" : "Suspend account"} submitVariant={u.status === "suspended" ? "primary" : "secondary"} className="mt-3">
              <input type="hidden" name="userId" value={u.id} /><input type="hidden" name="action" value={u.status === "suspended" ? "reactivate" : "suspend"} />
              <TextArea label="Reason (kept in the record)" name="reason" rows={3} required minLength={10} />
            </ActionForm>
          </Card>
          <Card>
            <h2 className="font-semibold">Staff notes</h2>
            <p className="mt-1 text-[0.85rem] text-ink-muted">Only admins see these. Leave out health details unless needed.</p>
            <ul className="mt-3 grid gap-3">
              {d.notes.map((n) => <li key={n.id} className="text-[0.92rem]"><p className="whitespace-pre-line">{n.body}</p><p className="text-[0.78rem] text-ink-muted">{n.author}, {fmtDateTime(n.created_at)}</p></li>)}
            </ul>
            <ActionForm action={customerNoteAction} submit="Add note" submitVariant="secondary" className="mt-3">
              <input type="hidden" name="userId" value={u.id} />
              <TextArea label="Note" name="body" rows={3} required maxLength={2000} />
            </ActionForm>
          </Card>
        </aside>
      </div>
    </>
  );
}

export default function CustomerPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Customer {...props} /></Suspense>;
}
