import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, PageTitle, Status } from "@/components/app/Panel";
import { ActionForm, TextArea } from "@/components/forms/ActionForm";
import { fmtDateTime } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { myTicket, TOPICS } from "@/server/support";
import { customerReplyAction } from "../actions";

export const metadata: Metadata = { title: "Support request", robots: { index: false } };
type Props = { params: Promise<{ id: string }> };

async function Ticket({ params }: Props) {
  const { id } = await params;
  const viewer = await requireViewer(`/account/support/${id}`);
  const d = await myTicket(viewer, id);
  if (!d) notFound();
  const { t, messages } = d;
  return (
    <>
      <p className="mb-2 text-[0.9rem]"><Link href="/account/support" className="text-ink-muted hover:underline">Help &amp; support</Link></p>
      <PageTitle sub={`${TOPICS[t.topic]}${t.ref_number ? `, ${t.ref_number}` : ""}. Opened ${fmtDateTime(t.created_at)}.`} actions={<Status value={t.status} />}>{t.subject}</PageTitle>
      {t.resolution && t.status === "resolved" && <Card className="mb-6"><p className="font-semibold">Resolution</p><p className="mt-1 whitespace-pre-line">{t.resolution}</p><p className="mt-2 text-[0.85rem] text-ink-muted">Reply below if this didn&apos;t solve it, and we&apos;ll reopen the request.</p></Card>}
      <ol className="mb-8 grid gap-3">
        {messages.map((m) => (
          <li key={m.id} className={`max-w-2xl rounded-[var(--radius-m)] border border-rule p-4 ${m.is_staff ? "bg-surface" : "ml-auto"}`}>
            <p className="text-[0.8rem] text-ink-muted">{m.is_staff ? "BMTech support" : "You"} · {fmtDateTime(m.created_at)}</p>
            <p className="mt-1 whitespace-pre-line">{m.body}</p>
          </li>
        ))}
      </ol>
      {t.status === "closed" ? <p className="text-ink-muted">This request is closed. <Link href="/account/support" className="underline">Open a new one</Link> if you still need help.</p> : (
        <ActionForm action={customerReplyAction} submit="Send" className="max-w-2xl">
          <input type="hidden" name="ticketId" value={t.id} />
          <TextArea label="Reply" name="body" rows={4} required maxLength={5000} />
        </ActionForm>
      )}
    </>
  );
}

export default function TicketPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Ticket {...props} /></Suspense>;
}
