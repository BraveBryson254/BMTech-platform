import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageTitle, Status, Table } from "@/components/app/Panel";
import { fmtDate } from "@/lib/format";
import { searchCustomers } from "@/server/admin/customers";
import { requireAdminPage } from "@/server/admin/guard";

export const metadata: Metadata = { title: "Customers · Admin", robots: { index: false } };
type Props = { searchParams: Promise<{ q?: string; status?: string }> };

async function Customers({ searchParams }: Props) {
  await requireAdminPage("/admin/customers", "customers.manage");
  const { q, status } = await searchParams;
  const st = status === "active" || status === "suspended" ? status : null;
  const rows = await searchCustomers(q ?? null, st);
  return (
    <>
      <PageTitle sub="Search by name, email, phone, or an order, booking or ticket number. Showing the newest 100 matches.">Customers</PageTitle>
      <form className="mb-6 flex flex-wrap items-end gap-3" role="search">
        <label className="grid gap-1 text-[0.9rem]">Search<input name="q" defaultValue={q ?? ""} className="h-10 w-80 rounded-[var(--radius-s)] border border-rule bg-surface px-3" /></label>
        <label className="grid gap-1 text-[0.9rem]">Status
          <select name="status" defaultValue={st ?? ""} className="h-10 rounded-[var(--radius-s)] border border-rule bg-surface px-3">
            <option value="">Any</option><option value="active">Active</option><option value="suspended">Suspended</option>
          </select>
        </label>
        <button className="h-10 rounded-full border border-rule px-4 text-[0.9rem] hover:border-accent">Search</button>
      </form>
      <Table head={["Name", "Contact", "Status", "Orders", "Bookings", "Open tickets", "Joined"]} empty={q ? "No one matches that search." : "No customers yet."}
        rows={rows.map((c) => [
          <span key="n"><Link href={`/admin/customers/${c.id}`} className="font-semibold hover:underline">{c.full_name}</Link>{c.is_admin && <span className="ml-2 text-[0.78rem] text-ink-muted">admin</span>}</span>,
          <span key="c">{c.email}{c.phone && <span className="block text-[0.8rem] text-ink-muted">{c.phone}</span>}</span>,
          <Status key="s" value={c.status} />, c.orders, c.bookings, c.open_tickets, fmtDate(c.created_at),
        ])} />
    </>
  );
}

export default function CustomersPage(props: Props) {
  return <Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Customers {...props} /></Suspense>;
}
