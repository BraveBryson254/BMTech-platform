"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "@/lib/cn";
import type { ActionResult } from "@/server/errors";

type Action = (prev: ActionResult, data: FormData) => Promise<ActionResult>;
const ErrorsContext = createContext<Record<string, string>>({});
const PendingContext = createContext(false);

/**
 * A form bound to a server action: shows the outcome, keeps field errors next to
 * their inputs and disables submit while pending. Works without JavaScript too.
 * With JavaScript, submission goes through a transition so a failed attempt keeps what
 * the person typed (React resets action forms otherwise); the form resets only on success.
 */
export function ActionForm({
  action,
  children,
  submit,
  className,
  encType,
  secondary,
  submitVariant = "primary",
}: {
  action: Action;
  children?: ReactNode;
  submit: string;
  className?: string;
  encType?: "multipart/form-data";
  secondary?: ReactNode;
  submitVariant?: "primary" | "secondary";
}) {
  const [state, formAction, pending] = useActionState(action, { ok: true });
  const ref = useRef<HTMLFormElement>(null);
  const fieldErrors = state.ok ? {} : (state.fieldErrors ?? {});
  useEffect(() => {
    if (state.ok && state.message) ref.current?.reset();
  }, [state]);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => formAction(data));
  };
  return (
    <ErrorsContext value={fieldErrors}>
      <PendingContext value={pending}>
      <form ref={ref} action={formAction} onSubmit={onSubmit} encType={encType} className={cn("grid gap-5", className)} noValidate>
        {children}
        <Outcome state={state} />
        <div className="flex flex-wrap items-center gap-4">
          <SubmitButton label={submit} variant={submitVariant} />
          {secondary}
        </div>
      </form>
      </PendingContext>
    </ErrorsContext>
  );
}

function Outcome({ state }: { state: ActionResult }) {
  if (state.ok && !state.message) return <div role="status" aria-live="polite" className="sr-only" />;
  return (
    <p
      role={state.ok ? "status" : "alert"}
      aria-live="polite"
      className={cn(
        "rounded-[var(--radius-s)] border px-4 py-3 text-[0.95rem]",
        state.ok ? "border-[color-mix(in_srgb,var(--accent)_50%,transparent)] text-ink" : "border-[#ff6b6b] text-[#ffb3b3]",
      )}
    >
      {state.ok ? state.message : state.error}
    </p>
  );
}

export function SubmitButton({ label, name, value, variant = "primary" }: { label: string; name?: string; value?: string; variant?: "primary" | "secondary" }) {
  const status = useFormStatus();
  const pending = useContext(PendingContext) || status.pending;
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      aria-disabled={pending}
      className={cn(
        "inline-flex min-h-12 items-center justify-center rounded-full px-6 text-[0.95rem] font-semibold transition-colors disabled:cursor-wait disabled:opacity-60",
        variant === "primary" ? "bg-accent text-accent-ink hover:bg-[color-mix(in_srgb,var(--accent)_86%,white)]" : "border border-rule text-ink hover:border-accent",
      )}
    >
      {pending ? "Working…" : label}
    </button>
  );
}

function useFieldIds(name: string | undefined, hint?: string) {
  const id = useId();
  const error = useContext(ErrorsContext)[name ?? ""];
  return {
    id,
    error,
    hintId: hint ? `${id}-hint` : undefined,
    errorId: error ? `${id}-error` : undefined,
  };
}

const control =
  "w-full min-h-12 rounded-[var(--radius-s)] border border-rule bg-surface-sunken px-3.5 text-ink placeholder:text-ink-muted aria-[invalid=true]:border-[#ff6b6b]";

function Shell({ id, label, hint, hintId, error, errorId, children, optional }: {
  id: string; label: string; hint?: string; hintId?: string; error?: string; errorId?: string; children: ReactNode; optional?: boolean;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[0.92rem] font-semibold">
        {label} {optional && <span className="font-normal text-ink-muted">(optional)</span>}
      </label>
      {hint && <p id={hintId} className="text-[length:var(--text-step--1)] text-ink-muted">{hint}</p>}
      {children}
      {error && <p id={errorId} className="text-[length:var(--text-step--1)] text-[#ff8a8a]">{error}</p>}
    </div>
  );
}

type Common = { label: string; hint?: string; optional?: boolean };

export function Input({ label, hint, optional, className, ...input }: Common & ComponentProps<"input">) {
  const f = useFieldIds(input.name, hint);
  return (
    <Shell {...f} label={label} hint={hint} optional={optional}>
      <input id={f.id} aria-invalid={f.error ? true : undefined} aria-describedby={[f.hintId, f.errorId].filter(Boolean).join(" ") || undefined}
        className={cn(control, className)} {...input} />
    </Shell>
  );
}

export function TextArea({ label, hint, optional, className, ...input }: Common & ComponentProps<"textarea">) {
  const f = useFieldIds(input.name, hint);
  return (
    <Shell {...f} label={label} hint={hint} optional={optional}>
      <textarea id={f.id} aria-invalid={f.error ? true : undefined} aria-describedby={[f.hintId, f.errorId].filter(Boolean).join(" ") || undefined}
        className={cn(control, "min-h-28 py-3", className)} {...input} />
    </Shell>
  );
}

export function Select({ label, hint, optional, options, placeholder, className, ...input }: Common & ComponentProps<"select"> & {
  options: { value: string; label: string }[]; placeholder?: string;
}) {
  const f = useFieldIds(input.name, hint);
  return (
    <Shell {...f} label={label} hint={hint} optional={optional}>
      <select id={f.id} aria-invalid={f.error ? true : undefined} aria-describedby={[f.hintId, f.errorId].filter(Boolean).join(" ") || undefined}
        className={cn(control, className)} {...input}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Shell>
  );
}

export function Checkbox({ label, hint, ...input }: { label: string; hint?: string } & ComponentProps<"input">) {
  const f = useFieldIds(input.name, hint);
  return (
    <div className="grid gap-1">
      <label className="flex items-start gap-3 text-[0.95rem]">
        <input type="checkbox" className="mt-1 size-5 accent-[var(--accent)]" aria-invalid={f.error ? true : undefined} {...input} />
        <span>{label}{hint && <span className="block text-[length:var(--text-step--1)] text-ink-muted">{hint}</span>}</span>
      </label>
      {f.error && <p className="text-[length:var(--text-step--1)] text-[#ff8a8a]">{f.error}</p>}
    </div>
  );
}
