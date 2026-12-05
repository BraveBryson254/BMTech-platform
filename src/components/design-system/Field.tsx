"use client";

import { useId, type ComponentProps } from "react";

/** Labelled text input with hint and error wiring for screen readers. */
export function Field({
  label,
  hint,
  error,
  ...input
}: { label: string; hint?: string; error?: string } & ComponentProps<"input">) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[0.92rem] font-semibold">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="text-[length:var(--text-step--1)] text-ink-muted">
          {hint}
        </p>
      )}
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        className="min-h-12 rounded-[var(--radius-s)] border border-rule bg-surface-sunken px-3.5 text-ink placeholder:text-ink-muted aria-[invalid=true]:border-[#ff6b6b]"
        {...input}
      />
      {error && (
        <p id={errorId} className="text-[length:var(--text-step--1)] text-[#ff8a8a]">
          {error}
        </p>
      )}
    </div>
  );
}
