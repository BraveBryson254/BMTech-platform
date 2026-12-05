import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { fmtDateTime } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { myTickets, TOPICS } from "@/server/support";
import { openTicketAction } from "./actions";

export const metadata: Metadata = { title: "Help & support", robots: { index: false } };

async function Support({ searchParams }: { searchParams: Promise<{ topic?: string; ref?: string }> }) {
  const viewer = await requireViewer("/account/support");
  const { topic, ref } = await searchParams;
  const tickets = await myTickets(viewer);
  return (
    <>
      <PageTitle sub="Ask about an order, booking, quotation or payment. Replies arrive here and by email.">Help &amp; support</PageTitle>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section>
          <h2 className="mb-3 font-semibold">Your requests</h2>
          <Table head={["Request", "Subject", "Status", "Updated"]} empty="You haven't asked for help yet."
            rows={tickets.map((t) => [
              <Link key="n" href={`/account/support/${t.id}`} className="font-semibold hover:underline">{t.number}</Link>,
              <span key="s">{t.subject}<span className="block text-[0.8rem] text-ink-muted">{TOPICS[t.topic]}</span></span>,
              <Status key="st" value={t.status} />, fmtDateTime(t.updated_at),
            ])} />
        </section>
        <Card>
          <h2 className="font-semibold">New request</h2>
          <ActionForm action={openTicketAction} submit="Send request" className="mt-3">
            <Select label="What is it about?" name="topic" required defaultValue={topic && topic in TOPICS ? topic : ""} placeholder="Choose one"
              options={Object.entries(TOPICS).map(([value, label]) => ({ value, label }))} />
            <Input label="Subject" name="subject" required maxLength={140} />
            <Input label="Order, booking or quotation number" name="refNumber" optional defaultValue={ref ?? ""} hint="e.g. BM-… or BK-… if it's about one" />
            <TextArea label="Message" name="body" rows={5} required minLength={10} maxLength={5000} hint="Leave out card numbers and passwords." />
          </ActionForm>
        </Card>
      </div>
    </>
  );
}

export default function SupportPage(props: { searchParams: Promise<{ topic?: string; ref?: string }> }) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Support {...props} /></Suspense>;
}
