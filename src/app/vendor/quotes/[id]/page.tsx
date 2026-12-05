import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input, TextArea } from "@/components/forms/ActionForm";
import { Thread } from "@/components/orders/Thread";
import { fmtDate, money } from "@/lib/format";
import { readMeasurements } from "@/server/quotes/quotes";
import { vendorQuoteRequest } from "@/server/quotes/queries";
import { requireVendorPage } from "@/server/vendors/guard";
import { declineQuoteAction, quoteMessageAction, sendQuoteAction } from "../../../quotes/actions";

export const metadata: Metadata = { title: "Quotation request · Vendor", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

async function Request({ params }: Props) {
  const { id } = await params;
  const { viewer, vendor } = await requireVendorPage(`/vendor/quotes/${id}`, { approved: true });
  const d = /^[0-9a-f-]{36}$/i.test(id) ? await vendorQuoteRequest(viewer, vendor.id, id) : null;
  if (!d) notFound();
  const { request: r, active, quotes, messages, docs } = d;
  const measurements = active ? await readMeasurements(viewer, id) : null;
  const canQuote = ["submitted", "quoted", "clarification_requested"].includes(r.status);
  const current = quotes.find((q) => q.status === "active" || q.status === "accepted");
  return (
    <>
      <PageTitle sub={`${r.number} · received ${fmtDate(r.created_at)}${r.product_name ? ` · ${r.product_name}` : r.category_name ? ` · ${r.category_name}` : ""}`} actions={<Status value={r.status} />}>{r.title}</PageTitle>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid h-fit gap-4">
          <Card><h2 className="font-semibold">Requirements</h2><p className="mt-2 whitespace-pre-line text-[0.93rem]">{r.requirements}</p></Card>
          {active ? (measurements || docs.length > 0) && (
            <Card>
              <h2 className="font-semibold">Health information</h2>
              <p className="mt-1 text-[0.8rem] text-ink-muted">Shared by the customer for this quotation only. Your access is logged and ends when the request closes.</p>
              {measurements && (
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.92rem]">
                  {measurements.side && <><dt className="text-ink-muted">Side</dt><dd>{measurements.side}</dd></>}
                  {measurements.heightCm && <><dt className="text-ink-muted">Height</dt><dd>{measurements.heightCm} cm</dd></>}
                  {measurements.weightKg && <><dt className="text-ink-muted">Weight</dt><dd>{measurements.weightKg} kg</dd></>}
                  {measurements.notes && <><dt className="text-ink-muted">Notes</dt><dd className="whitespace-pre-line">{measurements.notes}</dd></>}
                </dl>
              )}
              <ul className="mt-2 grid gap-1 text-[0.92rem]">{docs.map((doc) => <li key={doc.id}><a href={`/files/${doc.file_id}`} className="underline">{doc.label}</a></li>)}</ul>
            </Card>
          ) : <Card><p className="text-[0.9rem] text-ink-muted">This request is closed, so any health information is no longer available to you.</p></Card>}
          <Card>
            <h2 className="mb-3 font-semibold">Conversation</h2>
            <Thread messages={messages} other="Customer" />
            {active && (
              <ActionForm action={quoteMessageAction} submit="Send message" submitVariant="secondary" className="mt-4">
                <input type="hidden" name="requestId" value={r.id} />
                <TextArea label="Message the customer" name="body" rows={2} required />
                {r.status !== "accepted" && <Checkbox name="clarify" label="I need this answered before I can quote" />}
              </ActionForm>
            )}
          </Card>
        </div>
        <div className="grid h-fit gap-4">
          <Card>
            <h2 className="font-semibold">Customer</h2>
            <p className="mt-2 text-[0.92rem]">{r.customer_name}<span className="block text-ink-muted">Prefers {r.preferred_contact}{r.status === "accepted" && <> · {r.customer_email}{r.customer_phone && ` · ${r.customer_phone}`}</>}</span></p>
            {r.status !== "accepted" && <p className="mt-2 text-[0.8rem] text-ink-muted">Contact details are shared once the customer accepts and pays. Use the conversation until then.</p>}
          </Card>
          {current && <Card><p className="text-[0.85rem] text-ink-muted">Your current quote (v{current.version})</p><p className="text-[1.2rem] font-semibold">{money(current.amount_minor + current.delivery_minor, current.currency)}</p><p className="text-[0.85rem] text-ink-muted">Valid until {fmtDate(current.valid_until)} · <Status value={current.status} /></p></Card>}
          {canQuote && (
            <Card>
              <h2 className="mb-3 font-semibold">{current ? "Send a revised quote" : "Send a quote"}</h2>
              <ActionForm action={sendQuoteAction} submit="Send quote">
                <input type="hidden" name="requestId" value={r.id} />
                <div className="grid grid-cols-2 gap-3">
                  <Input label="Price (KES)" name="amount" inputMode="decimal" required />
                  <Input label="Delivery (KES)" name="delivery" inputMode="decimal" optional />
                  <Input label="Valid for (days)" name="validDays" inputMode="numeric" defaultValue="14" required />
                  <Input label="Ready in (days)" name="leadTimeDays" inputMode="numeric" defaultValue="7" required />
                </div>
                <TextArea label="What’s included" name="notes" rows={4} hint="Materials, fittings, follow-up visits, warranty." required />
              </ActionForm>
              <details className="mt-4">
                <summary className="cursor-pointer text-[0.9rem] text-ink-muted hover:text-ink">Can’t take this on?</summary>
                <ActionForm action={declineQuoteAction} submit="Decline request" submitVariant="secondary" className="mt-3">
                  <input type="hidden" name="requestId" value={r.id} />
                  <TextArea label="Reason (shown to the customer)" name="reason" rows={2} required />
                </ActionForm>
              </details>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

export default function VendorQuotePage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Request {...props} /></Suspense>;
}
