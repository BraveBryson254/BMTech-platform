import Link from "next/link";
import type { ReactNode } from "react";
import { Container } from "@/components/design-system";
import { cn } from "@/lib/cn";

/** Layout for signed-in areas (account, vendor, provider, admin): side navigation + content. */
export function Panel({ title, nav, children }: { title: string; nav: { href: string; label: string }[]; children: ReactNode }) {
  return (
    <Container className="grid grid-cols-[minmax(0,1fr)] gap-8 pb-20 pt-8 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label={title} className="lg:sticky lg:top-32 lg:self-start">
        <p className="mb-3 text-[0.85rem] font-semibold text-ink-muted">{title}</p>
        <ul className="flex gap-1 overflow-x-auto pb-2 lg:grid lg:overflow-visible">
          {nav.map((n) => (
            <li key={n.href}>
              <Link href={n.href} className="block whitespace-nowrap rounded-[var(--radius-s)] px-3 py-2 text-[0.93rem] hover:bg-surface-raised">{n.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0">{children}</div>
    </Container>
  );
}

export function PageTitle({ children, actions, sub }: { children: ReactNode; actions?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-[length:var(--text-step-2)] font-semibold tracking-[-0.02em]">{children}</h1>
        {sub && <p className="mt-1 text-ink-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-[var(--radius-m)] border border-rule bg-surface-raised p-5", className)}>{children}</section>;
}

export function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <p className="rounded-[var(--radius-m)] border border-dashed border-rule px-5 py-8 text-center text-ink-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-[var(--radius-m)] border border-rule">
      <table className="w-full min-w-[640px] text-left text-[0.92rem]">
        <thead className="bg-surface-raised text-[0.82rem] text-ink-muted">
          <tr>{head.map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[var(--rule)]">
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="px-4 py-3 align-top">{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-[var(--radius-m)] border border-rule bg-surface-raised p-4">
      <p className="text-[0.85rem] text-ink-muted">{label}</p>
      <p className="mt-1 text-[1.4rem] font-semibold">{value}</p>
      {note && <p className="mt-1 text-[0.8rem] text-ink-muted">{note}</p>}
    </div>
  );
}

const tones: Record<string, string> = {
  good: "border-[#1fbf7a] text-[#7ee2b3]",
  warn: "border-[#f2a93b] text-[#f6c77e]",
  bad: "border-[#ff6b6b] text-[#ffb3b3]",
  neutral: "border-rule text-ink-muted",
};
const STATUS_TONE: Record<string, keyof typeof tones> = {
  approved: "good", active: "good", published: "good", paid: "good", delivered: "good", confirmed: "good", verified: "good", completed: "good", succeeded: "good", accepted: "good", released: "good", refund_completed: "good", ready_for_dispatch: "warn", shipped: "warn", pending_approval: "warn", refund_requested: "warn", refund_approved: "warn", refund_processing: "warn", partially_refunded: "warn", refunded: "neutral", refund_failed: "bad",
  pending_review: "warn", pending: "warn", pending_payment: "warn", grace_period: "warn", changes_requested: "warn", awaiting_payment: "warn", under_review: "warn", submitted: "warn", held: "warn", pending_confirmation: "warn", past_due: "warn", processing: "warn", expiring_soon: "warn", quoted: "warn", sent: "warn",
  open: "warn", in_progress: "warn", awaiting_customer: "neutral", escalated: "bad", resolved: "good", closed: "neutral", urgent: "bad", high: "warn", normal: "neutral", low: "neutral",
  rejected: "bad", suspended: "bad", expired: "bad", cancelled: "bad", failed: "bad", payment_failed: "bad", revoked: "bad", declined: "bad",
};

export function Status({ value }: { value: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.78rem] font-medium", tones[STATUS_TONE[value] ?? "neutral"])}>
      {value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ")}
    </span>
  );
}
