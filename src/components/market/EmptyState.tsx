import Link from "next/link";

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: { href: string; label: string } }) {
  return (
    <div className="rounded-[var(--radius-m)] border border-dashed border-rule px-6 py-12 text-center">
      <p className="text-[1.05rem] font-semibold">{title}</p>
      {body && <p className="mx-auto mt-2 max-w-md text-[0.95rem] text-ink-muted">{body}</p>}
      {action && (
        <Link href={action.href} className="mt-5 inline-flex min-h-11 items-center rounded-full border border-rule px-5 font-semibold hover:border-accent">
          {action.label}
        </Link>
      )}
    </div>
  );
}
