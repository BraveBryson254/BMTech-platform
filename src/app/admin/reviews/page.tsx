import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { ActionForm, Input } from "@/components/forms/ActionForm";
import { fmtDateTime } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";
import { getSetting } from "@/server/settings";
import { moderateReviewAction } from "../actions";

export const metadata: Metadata = { title: "Reviews · Admin", robots: { index: false } };
type Props = { searchParams: Promise<{ view?: string }> };

const VIEWS = { queue: "Needs a decision", published: "Published", hidden: "Hidden or removed" } as const;

async function Reviews({ searchParams }: Props) {
  await requireAdminPage("/admin/reviews", "reviews.moderate");
  const { view: v } = await searchParams;
  const view = (v && v in VIEWS ? v : "queue") as keyof typeof VIEWS;
  const where = view === "queue"
    ? "r.status = 'pending' or exists (select 1 from review_reports x where x.review_id = r.id and x.status = 'open')"
    : view === "published" ? "r.status = 'published'" : "r.status in ('hidden', 'removed')";
  const d = await asService(async (sql) => ({
    mode: await getSetting(sql, "reviews.moderation"),
    rows: await sql.query<{ id: string; kind: string; rating: number; body: string | null; status: string; created_at: Date; subject: string | null; provider_slug: string | null; reports: string[] | null; note: string | null }>(
      `select r.id, r.kind, r.rating, r.body, r.status, r.created_at, coalesce(s.name || ' · ' || p.display_name, pr.name) subject, p.slug provider_slug, r.moderation_note note,
              (select array_agg(x.reason || coalesce(': ' || x.detail, '')) from review_reports x where x.review_id = r.id and x.status = 'open') reports
         from reviews r left join services s on s.id = r.service_id left join providers p on p.id = r.provider_id left join products pr on pr.id = r.product_id
        where ${where} order by r.created_at desc limit 100`),
  }));
  const act = (id: string, action: string, label: string, variant?: "secondary") => (
    <ActionForm key={action} action={moderateReviewAction} submit={label} submitVariant={variant}>
      <input type="hidden" name="reviewId" value={id} /><input type="hidden" name="op" value={action} />
      {action !== "publish" && <Input label="Reason (sent to the author)" name="note" required />}
    </ActionForm>
  );
  return (
    <>
      <PageTitle sub={`Moderation is ${d.mode === "pre" ? "before publishing" : "after publishing"}. Change it in Settings. Authors stay anonymous to the public.`}>Reviews</PageTitle>
      <nav className="mb-4 flex gap-4 text-[0.92rem]">
        {Object.entries(VIEWS).map(([k, label]) => <Link key={k} href={`/admin/reviews?view=${k}`} aria-current={k === view ? "page" : undefined} className={k === view ? "font-semibold underline" : "text-ink-muted hover:text-ink"}>{label}</Link>)}
      </nav>
      <Table head={["Review", "About", "Reports", "Status", ""]} empty={view === "queue" ? "Nothing to decide." : "No reviews here."}
        rows={d.rows.map((r) => [
          <span key="r" className="block max-w-md"><span aria-label={`${r.rating} of 5`}>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span>
            {r.body && <span className="mt-1 block whitespace-pre-line text-[0.9rem]">{r.body}</span>}
            <span className="block text-[0.78rem] text-ink-muted">{fmtDateTime(r.created_at)}</span></span>,
          r.provider_slug ? <Link key="s" href={`/providers/${r.provider_slug}`} className="hover:underline">{r.subject}</Link> : r.subject ?? "—",
          r.reports?.length ? <ul key="x" className="grid gap-1 text-[0.85rem]">{r.reports.map((x, i) => <li key={i}>{x.replace(/_/g, " ")}</li>)}</ul> : "—",
          <span key="st"><Status value={r.status} />{r.note && <span className="mt-1 block text-[0.78rem] text-ink-muted">{r.note}</span>}</span>,
          <div key="a" className="grid gap-2">
            {r.status !== "published" && r.status !== "removed" && act(r.id, "publish", r.reports?.length ? "Publish (dismiss reports)" : "Publish")}
            {r.status === "published" && r.reports?.length ? act(r.id, "publish", "Keep (dismiss reports)", "secondary") : null}
            {r.status !== "removed" && (
              <details><summary className="cursor-pointer text-[0.85rem] text-ink-muted">Hide or remove</summary>
                <div className="mt-2 grid gap-2">{r.status !== "hidden" && act(r.id, "hide", "Hide", "secondary")}{act(r.id, "remove", "Remove", "secondary")}</div>
              </details>
            )}
          </div>,
        ])} />
    </>
  );
}

export default function ReviewsPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Reviews {...props} /></Suspense>;
}
