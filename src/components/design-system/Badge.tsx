import { cn } from "@/lib/cn";
import type { ReactNode } from "react";

type Tone = "neutral" | "accent" | "provisional" | "awaiting";

const tones: Record<Tone, string> = {
  neutral: "border-rule text-ink-muted",
  accent: "border-[color-mix(in_srgb,var(--accent)_55%,transparent)] text-ink",
  provisional:
    "border-[color-mix(in_srgb,var(--bm-champagne)_60%,transparent)] text-ink bg-[color-mix(in_srgb,var(--bm-champagne)_14%,transparent)]",
  awaiting: "border-dashed border-[color-mix(in_srgb,var(--ink)_35%,transparent)] text-ink-muted",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.78rem] font-medium leading-5",
        tones[tone],
      )}
    >
      {children}
    </span>
  );
}
