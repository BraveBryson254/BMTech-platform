import Link from "next/link";
import { money } from "@/lib/format";
import type { ServiceCard as Card } from "@/server/providers/queries";

const MODES: Record<string, string> = { in_person: "At the practice", at_customer: "Home visit", online: "Online", hybrid: "Hybrid" };

export function ServiceCard({ s }: { s: Card }) {
  return (
    <Link href={`/services/${s.slug}`} className="group grid gap-2 rounded-[var(--radius-m)] border border-rule bg-surface-raised p-5 hover:border-accent">
      <p className="text-[0.82rem] text-ink-muted">{s.category}</p>
      <h3 className="font-semibold group-hover:underline">{s.name}</h3>
      <p className="text-[0.9rem] text-ink-muted">{s.provider_name}{s.city && ` · ${s.city}`}</p>
      <p className="text-[0.85rem] text-ink-muted">{s.duration_minutes} min · {s.delivery_modes.map((m) => MODES[m] ?? m).join(", ")}</p>
      <p className="mt-1 font-semibold">{s.price_mode === "quote" || s.price_minor == null ? "Price on request" : `${s.price_mode === "both" ? "From " : ""}${money(s.price_minor, s.currency)}`}</p>
      {s.regulated && <p className="text-[0.8rem] text-[#7ee2b3]">Licence verified by BMTech</p>}
    </Link>
  );
}
