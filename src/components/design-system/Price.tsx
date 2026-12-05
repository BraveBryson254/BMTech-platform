import { describePrice, taxNote, type PriceSpec } from "@/lib/money";
import { Badge } from "./Badge";

/**
 * The only component allowed to render a commercial price.
 * Prices come from the database (Phase 3+); nothing here hardcodes an amount.
 */
export function Price({ spec, size = "md" }: { spec: PriceSpec; size?: "md" | "lg" }) {
  const note = taxNote(spec);
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span
        className={
          size === "lg"
            ? "font-display text-[length:var(--text-step-2)] font-medium tracking-tight"
            : "text-[length:var(--text-step-1)] font-semibold"
        }
      >
        {describePrice(spec)}
      </span>
      {note && <span className="text-[length:var(--text-step--1)] text-ink-muted">{note}</span>}
      {spec.provisional && <Badge tone="provisional">Provisional price</Badge>}
    </div>
  );
}
