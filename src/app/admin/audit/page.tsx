import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle, Table } from "@/components/app/Panel";
import { Pagination } from "@/components/market/Pagination";
import { fmtDateTime } from "@/lib/format";
import { requireAdminPage } from "@/server/admin/guard";
import { asService } from "@/server/db";

export const metadata: Metadata = { title: "Audit log · Admin", robots: { index: false } };
type Props = { searchParams: Promise<{ page?: string; q?: string }> };
const PER = 50;

async function Log({ searchParams }: Props) {
  await requireAdminPage("/admin/audit", "audit.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const q = sp.q?.trim().slice(0, 60) || null;
  const { rows, total } = await asService(async (sql) => {
    const where = "($1::text is null or e.action ilike '%' || $1 || '%' or e.target_type = $1 or e.target_id = $1)";
    const rows = await sql.query<{ id: number; created_at: Date; actor: string | null; actor_kind: string; action: string; target_type: string; target_id: string | null; reason: string | null }>(
      `select e.id, e.created_at, u.email actor, e.actor_kind, e.action, e.target_type, e.target_id, e.reason
         from audit.events e left join users u on u.id = e.actor_id where ${where} order by e.id desc limit ${PER} offset ${(page - 1) * PER}`, [q]);
    const [{ n }] = await sql.query<{ n: number }>(`select count(*)::int n from audit.events e where ${where}`, [q]);
    return { rows, total: n };
  });
  return (
    <>
      <form className="mb-4 flex gap-2" role="search">
        <label htmlFor="audit-q" className="sr-only">Filter by action, type or record id</label>
        <input id="audit-q" name="q" defaultValue={q ?? ""} placeholder="Filter by action, type or record id" className="min-h-11 flex-1 rounded-full border border-rule bg-surface-sunken px-4" />
        <button className="min-h-11 rounded-full border border-rule px-5 font-semibold hover:border-accent">Filter</button>
      </form>
      <Table head={["When", "Who", "Action", "Record", "Reason"]} empty="No matching events."
        rows={rows.map((r) => [fmtDateTime(r.created_at), r.actor ?? r.actor_kind, <code key="a" className="text-[0.85rem]">{r.action}</code>,
          <span key="t" className="text-[0.85rem]">{r.target_type}<span className="block break-all text-ink-muted">{r.target_id}</span></span>, r.reason ?? ""])} />
      <Pagination page={page} pages={Math.max(1, Math.ceil(total / PER))} base="/admin/audit" params={sp} />
    </>
  );
}

export default function AuditPage(props: Props) {
  return <><PageTitle sub="Every admin decision and money movement. Entries can't be edited or deleted.">Audit log</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Log {...props} /></Suspense></>;
}
