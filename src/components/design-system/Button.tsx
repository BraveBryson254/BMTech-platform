"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { type ComponentProps, type PointerEvent, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "quiet";

interface BaseProps {
  variant?: Variant;
  /** Gentle pull toward the pointer on fine-pointer devices; off for reduced motion. */
  magnetic?: boolean;
  children: ReactNode;
  className?: string;
}

const base =
  "group relative inline-flex min-h-12 items-center whitespace-nowrap justify-center gap-2 rounded-full px-6 text-[0.95rem] font-semibold tracking-[0.01em] transition-[background-color,color,border-color,transform] duration-300 ease-[var(--ease-out-expo)] disabled:cursor-not-allowed disabled:opacity-50";

const variants: Record<Variant, string> = {
  primary:
    "bg-accent text-accent-ink hover:bg-[color-mix(in_srgb,var(--accent)_86%,white)] shadow-[0_0_0_1px_color-mix(in_srgb,var(--accent)_60%,transparent)]",
  secondary:
    "border border-[color-mix(in_srgb,var(--ink)_28%,transparent)] text-ink hover:border-accent hover:text-ink",
  quiet: "px-1 text-ink underline decoration-[color-mix(in_srgb,var(--accent)_70%,transparent)] decoration-2 underline-offset-[6px] hover:decoration-accent",
};

/** Pointer handlers for the magnetic effect; they act on the event target, no refs needed. */
function magnetHandlers(enabled: boolean) {
  if (!enabled) return {};
  return {
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (e.pointerType !== "mouse") return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const el = e.currentTarget;
      const r = el.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / r.width;
      const dy = (e.clientY - (r.top + r.height / 2)) / r.height;
      el.style.transform = `translate(${(dx * 8).toFixed(1)}px, ${(dy * 6).toFixed(1)}px)`;
    },
    onPointerLeave(e: PointerEvent<HTMLElement>) {
      e.currentTarget.style.transform = "";
    },
  };
}

export function ButtonLink({
  href,
  variant = "primary",
  magnetic = false,
  className,
  children,
  ...rest
}: BaseProps & Omit<ComponentProps<typeof Link>, "className" | "children">) {
  return (
    <Link
      href={href}
      {...magnetHandlers(magnetic)}
      className={cn(base, variants[variant], className)}
      {...rest}
    >
      {children}
    </Link>
  );
}

export function Button({
  variant = "primary",
  magnetic = false,
  className,
  children,
  type = "button",
  ...rest
}: BaseProps & Omit<ComponentProps<"button">, "className" | "children">) {
  return (
    <button
      type={type}
      {...magnetHandlers(magnetic)}
      className={cn(base, variants[variant], className)}
      {...rest}
    >
      {children}
    </button>
  );
}
