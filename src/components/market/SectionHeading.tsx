import Link from "next/link";

export function SectionHeading({ title, href, linkLabel = "See all" }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <h2 className="font-display text-[length:var(--text-step-2)] font-semibold tracking-[-0.02em]">{title}</h2>
      {href && <Link href={href} className="shrink-0 text-[0.92rem] font-semibold text-ink-muted hover:text-ink">{linkLabel}</Link>}
    </div>
  );
}
