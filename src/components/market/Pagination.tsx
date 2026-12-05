import Link from "next/link";

/** Server-rendered pager that keeps the current filters. */
export function Pagination({ page, pages, base, params }: { page: number; pages: number; base: string; params: Record<string, string | string[] | undefined> }) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (k === "page" || v == null) continue;
      for (const item of Array.isArray(v) ? v : [v]) q.append(k, item);
    }
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  const cls = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-rule px-4 font-semibold hover:border-accent";
  return (
    <nav aria-label="Pages" className="mt-10 flex items-center justify-center gap-3">
      {page > 1 && <Link className={cls} href={href(page - 1)} rel="prev">Previous</Link>}
      <span className="text-[0.92rem] text-ink-muted">Page {page} of {pages}</span>
      {page < pages && <Link className={cls} href={href(page + 1)} rel="next">Next</Link>}
    </nav>
  );
}
