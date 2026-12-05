import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDateTime } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { ticketQueue, TOPICS } from "@/server/support";

export const metadata: Metadata = { title: "Support desk · Admin", robots: { index: false } };
type Props = { searchParams: Promise<{ view?: string; q?: string }> };

const VIEWS = { active: "All open", mine: "Assigned to me", unassigned: "Unassigned", escalated: "Escalated", complaints: "Complaints", done: "Resolved and closed" } as const;

async function Queue({ searchParams }: Props) {
  await requireAdminPage("/admin/support", "support.manage");
  const { view: v, q } = await searchParams;
  const view = (v && v in VIEWS ? v : "active") as keyof typeof VIEWS;
  const rows = await ticketQueue({ view, q });
  return (
    <>
      <PageTitle sub="Urgent and high priority first, then oldest. Tickets without a first reply past the target time are marked overdue.">Support desk</PageTitle>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-4 text-[0.92rem]">
          {Object.entries(VIEWS).map(([k, label]) => (
            <Link key={k} href={`/admin/support?view=${k}`} aria-current={k === view ? "page" : undefined} className={k === view ? "font-semibold underline" : "text-ink-muted hover:text-ink"}>{label}</Link>
          ))}
        </nav>
        <form className="flex gap-2" role="search">
          <input type="hidden" name="view" value={view} />
          <label className="sr-only" htmlFor="q">Search tickets</label>
          <input id="q" name="q" defaultValue={q ?? ""} placeholder="Ticket, subject, email or order number" className="h-10 w-72 rounded-[var(--radius-s)] border border-rule bg-surface px-3" />
          <button className="h-10 rounded-full border border-rule px-4 text-[0.9rem] hover:border-accent">Search</button>
        </form>
      </div>
      <Table head={["Ticket", "Customer", "Priority", "Status", "Assigned", "Opened"]} empty="No tickets here."
        rows={rows.map((t) => [
          <span key="t" className="block max-w-sm"><Link href={`/admin/support/${t.id}`} className="font-semibold hover:underline">{t.number}</Link> {t.subject}
            <span className="block text-[0.8rem] text-ink-muted">{TOPICS[t.topic]}{t.ref_number && `, ${t.ref_number}`}</span></span>,
          <span key="c">{t.customer}<span className="block text-[0.8rem] text-ink-muted">{t.email}</span></span>,
          <Status key="p" value={t.priority} />,
          <span key="s"><Status value={t.status} />{t.overdue && <span className="mt-1 block text-[0.78rem] font-semibold text-[#f6c77e]">Overdue for a first reply</span>}</span>,
          t.assignee ?? "—", fmtDateTime(t.created_at),
        ])} />
    </>
  );
}

export default function SupportQueuePage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Queue {...props} /></Suspense>;
}
