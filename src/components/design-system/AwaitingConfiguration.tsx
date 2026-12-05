import type { ReactNode } from "react";

/**
 * Honest placeholder for anything that needs founder input or a later phase.
 * Never replaced by invented content.
 */
export function AwaitingConfiguration({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="rounded-[var(--radius-m)] border border-dashed border-[color-mix(in_srgb,var(--ink)_30%,transparent)] px-5 py-4"
    >
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-[length:var(--text-step--1)] text-ink-muted">{children}</div>}
    </div>
  );
}
