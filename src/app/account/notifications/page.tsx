import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/Panel";
import { fmtDateTime } from "@/lib/format";
import { requireViewer } from "@/server/auth/guards";
import { asUser } from "@/server/db";
import { markNotificationsReadAction } from "../actions";

export const metadata: Metadata = { title: "Notifications", robots: { index: false } };

async function List() {
  const viewer = await requireViewer("/account/notifications");
  const items = await asUser(viewer.id, (sql) =>
    sql.query<{ id: string; title: string; body: string; link: string | null; created_at: Date; read_at: Date | null }>(
      "select id, title, body, link, created_at, read_at from notifications where user_id = app.uid() and channel = 'in_app' order by created_at desc limit 100",
    ),
  );
  const unread = items.some((n) => !n.read_at);
  return (
    <>
      <PageTitle actions={unread && <form action={markNotificationsReadAction}><button className="min-h-10 rounded-full border border-rule px-4 text-[0.9rem] font-semibold hover:border-accent">Mark all as read</button></form>}>
        Notifications
      </PageTitle>
      {items.length === 0 ? (
        <p className="text-ink-muted">Nothing yet. Order, quotation and booking updates appear here.</p>
      ) : (
        <ul className="divide-y divide-[var(--rule)] rounded-[var(--radius-m)] border border-rule">
          {items.map((n) => (
            <li key={n.id} className="flex gap-3 px-4 py-3.5">
              <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-accent"}`} />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{n.link ? <Link href={n.link} className="hover:underline">{n.title}</Link> : n.title}{!n.read_at && <span className="sr-only"> (unread)</span>}</p>
                <p className="text-[0.92rem] text-ink-muted">{n.body}</p>
                <p className="mt-1 text-[0.8rem] text-ink-muted">{fmtDateTime(n.created_at)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function NotificationsPage() {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><List /></Suspense>;
}
