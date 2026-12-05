import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, PageTitle, Stat } from "@/components/app/Panel";
import { platformCounts } from "@/server/admin/analytics";
import { requireAdminPage } from "@/server/admin/guard";
import type { Permission } from "@/server/auth/guards";
import { asService } from "@/server/db";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

const QUEUES: { key: string; label: string; href: string; perm: Permission; sql: string }[] = [
  { key: "vendors", label: "Vendor applications", href: "/admin/vendors", perm: "vendors.review", sql: "select count(*)::int from vendors where status = 'pending_review'" },
  { key: "products", label: "Products to review", href: "/admin/products", perm: "products.moderate", sql: "select count(*)::int from products where approval_status = 'pending'" },
  { key: "providers", label: "Providers or licences to verify", href: "/admin/providers", perm: "providers.verify", sql: "select count(distinct p.id)::int from providers p where p.verification_status in ('pending_verification', 'under_review', 'renewal_pending') or exists (select 1 from licences l where l.provider_id = p.id and l.status in ('submitted', 'under_review'))" },
  { key: "rules", label: "Licence rules to confirm", href: "/admin/providers", perm: "providers.verify", sql: "select count(*)::int from licence_rules where needs_review" },
  { key: "services", label: "Services to review", href: "/admin/services", perm: "services.moderate", sql: "select count(*)::int from services where approval_status = 'pending'" },
  { key: "refunds", label: "Refunds waiting", href: "/admin/finance", perm: "finance.manage", sql: "select count(*)::int from commerce.refunds where status in ('requested', 'approved', 'failed')" },
  { key: "payouts", label: "Payouts to approve", href: "/admin/finance", perm: "finance.manage", sql: "select count(*)::int from commerce.payouts where status = 'pending_approval'" },
  { key: "commission", label: "Commission proposals", href: "/admin/settings", perm: "settings.manage", sql: "select count(*)::int from commerce.commission_rules where not is_active and deactivated_at is null" },
  { key: "fx", label: "No USD→KES rate", href: "/admin/finance", perm: "finance.manage", sql: "select (not exists (select 1 from fx_rate_history where base = 'USD' and quote = 'KES'))::int" },
  { key: "mail", label: "Notifications that failed to send", href: "/admin/settings", perm: "settings.manage", sql: "select count(*)::int from notifications where status = 'failed' and created_at > now() - interval '7 days'" },
];
const COUNT_LABELS: Record<string, string> = { customers: "Active accounts", vendors_selling: "Vendors selling", products_live: "Products live", providers_listed: "Providers listed", services_live: "Services live" };

async function Overview() {
  const viewer = await requireAdminPage("/admin");
  const mine = QUEUES.filter((q) => viewer.permissions.has(q.perm));
  const [counts, queues] = await Promise.all([
    platformCounts(),
    asService(async (sql) => Promise.all(mine.map(async (q) => ({ ...q, n: Number(Object.values((await sql.query<Record<string, number>>(q.sql))[0])[0]) })))),
  ]);
  const open = queues.filter((q) => q.n > 0);
  return (
    <>
      <div className="mb-8 grid gap-3 sm:grid-cols-3 xl:grid-cols-5">{counts.map((c) => <Stat key={c.k} label={COUNT_LABELS[c.k] ?? c.k} value={c.n} />)}</div>
      <h2 className="mb-3 font-semibold">Needs attention</h2>
      {open.length === 0 ? <Card><p className="text-ink-muted">Nothing waiting for you.</p></Card> : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {open.map((q) => (
            <li key={q.key}><Link href={q.href} className="flex items-center justify-between rounded-[var(--radius-s)] border border-rule bg-surface-raised px-4 py-3 hover:border-accent">
              <span>{q.label}</span><span className="font-semibold tabular-nums">{q.key === "fx" ? "Set it" : q.n}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function AdminHome() {
  return <><PageTitle>Overview</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Overview /></Suspense></>;
}
