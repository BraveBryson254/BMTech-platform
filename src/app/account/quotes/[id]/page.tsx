import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, TextArea } from "@/components/forms/ActionForm";
import { AddressFields, type Address } from "@/components/orders/AddressFields";
import { Thread } from "@/components/orders/Thread";
import { fmtDate, money } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { asUser, one } from "@/server/db";
import { readMeasurements } from "@/server/quotes/quotes";
import { customerQuoteGroup } from "@/server/quotes/queries";
import { acceptQuoteAction, cancelQuoteGroupAction, quoteMessageAction } from "../../../quotes/actions";

export const metadata: Metadata = { title: "Quotation request", robots: { index: false } };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> };

async function Group({ params, searchParams }: Props) {
  const { id } = await params;
  const viewer = await requireViewer(`/account/quotes/${id}`);
  const d = /^[0-9a-f-]{36}$/i.test(id) ? await customerQuoteGroup(viewer, id) : null;
  if (!d) notFound();
  const { group: g, requests, docs, order } = d;
  const [measurements, addr] = await Promise.all([
    requests[0] ? readMeasurements(viewer, requests[0].id) : null,
    asUser(viewer.id, (sql) => one<Address>(sql, "select recipient, phone, line1, line2, city, region from addresses where user_id = $1 order by is_default desc limit 1", [viewer.id])),
  ]);
  const open = g.status === "open";
  return (
    <>
      <PageTitle sub={`${g.number} · sent ${fmtDate(g.created_at)}${g.product_name ? ` · ${g.product_name}` : g.category_name ? ` · ${g.category_name}` : ""}`} actions={<Status value={g.status} />}>{g.title}</PageTitle>
      {(await searchParams).sent && <p role="status" className="mb-6 rounded-[var(--radius-s)] border border-accent px-4 py-3">Request sent. Vendors will reply here, and we’ll notify you.</p>}
      {order && <Card className="mb-6"><p>Order from this quotation: <Link href={`/account/orders/${order.id}`} className="font-semibold underline">view order</Link> <Status value={order.status} /></p></Card>}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid h-fit gap-4">
          {requests.map((r) => {
            const q = r.quotes.find((x) => x.status === "active" || x.status === "accepted");
            return (
              <Card key={r.id}>
                <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-semibold"><Link href={`/store/${r.store_slug}`} className="hover:underline">{r.store_name}</Link></h2>
                  <Status value={r.status} />
                </header>
                {q ? (
                  <div className="rounded-[var(--radius-s)] border border-rule p-4">
                    <p className="text-[1.3rem] font-semibold">{money(q.amount_minor + q.delivery_minor, q.currency)}</p>
                    <p className="text-[0.88rem] text-ink-muted">{money(q.amount_minor, q.currency)} + delivery {money(q.delivery_minor, q.currency)} · ready in {q.lead_time_days} days · valid until {fmtDate(q.valid_until)}{q.version > 1 && ` · revision ${q.version}`}</p>
                    <p className="mt-3 whitespace-pre-line text-[0.93rem]">{q.notes}</p>
                    {open && q.status === "active" && q.valid_until > new Date() && (
                      <details className="mt-4">
                        <summary className="cursor-pointer font-semibold text-accent">Accept this quote and pay</summary>
                        <ActionForm action={acceptQuoteAction} submit={`Pay ${money(q.amount_minor + q.delivery_minor, q.currency)}`} className="mt-4">
                          <input type="hidden" name="quoteId" value={q.id} />
                          <AddressFields a={addr} name={viewer.fullName} />
                          <p className="text-[0.85rem] text-ink-muted">Other vendors are told you chose another offer only after your payment is confirmed.</p>
                        </ActionForm>
                      </details>
                    )}
                  </div>
                ) : <p className="text-[0.93rem] text-ink-muted">{r.status === "declined" ? "This vendor declined." : "No quote yet."}</p>}
                {r.quotes.filter((x) => x !== q).length > 0 && (
                  <p className="mt-2 text-[0.82rem] text-ink-muted">Earlier: {r.quotes.filter((x) => x !== q).map((x) => `${money(x.amount_minor + x.delivery_minor, x.currency)} (${x.status})`).join(", ")}</p>
                )}
                <div className="mt-4 grid gap-3 border-t border-rule pt-4">
                  <Thread messages={r.messages} other={r.store_name} />
                  {(open || r.status === "accepted") && !["declined", "rejected", "cancelled"].includes(r.status) && (
                    <ActionForm action={quoteMessageAction} submit="Send message" submitVariant="secondary">
                      <input type="hidden" name="requestId" value={r.id} />
                      <TextArea label={`Message ${r.store_name}`} name="body" rows={2} required />
                    </ActionForm>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
        <div className="grid h-fit gap-4">
          <Card><h2 className="font-semibold">Your requirements</h2><p className="mt-2 whitespace-pre-line text-[0.92rem] text-ink-muted">{g.requirements}</p><p className="mt-2 text-[0.85rem] text-ink-muted">Contact by {g.preferred_contact}</p></Card>
          {(measurements || docs.length > 0) && (
            <Card>
              <h2 className="font-semibold">Health information shared</h2>
              {measurements && (
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.9rem]">
                  {measurements.side && <><dt className="text-ink-muted">Side</dt><dd>{measurements.side}</dd></>}
                  {measurements.heightCm && <><dt className="text-ink-muted">Height</dt><dd>{measurements.heightCm} cm</dd></>}
                  {measurements.weightKg && <><dt className="text-ink-muted">Weight</dt><dd>{measurements.weightKg} kg</dd></>}
                  {measurements.notes && <><dt className="text-ink-muted">Notes</dt><dd className="whitespace-pre-line">{measurements.notes}</dd></>}
                </dl>
              )}
              <ul className="mt-2 grid gap-1 text-[0.9rem]">{docs.map((doc) => <li key={doc.id}><a href={`/files/${doc.file_id}`} className="underline">{doc.label}</a> <span className="text-ink-muted">· deleted {fmtDate(doc.delete_after)}</span></li>)}</ul>
              <p className="mt-2 text-[0.8rem] text-ink-muted">Only the vendors you chose, while they handle this request, can open these. Every view is logged.</p>
            </Card>
          )}
          {open && (
            <ActionForm action={cancelQuoteGroupAction} submit="Cancel request" submitVariant="secondary"><input type="hidden" name="groupId" value={g.id} /></ActionForm>
          )}
        </div>
      </div>
    </>
  );
}

export default function QuoteGroupPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Group {...props} /></Suspense>;
}
