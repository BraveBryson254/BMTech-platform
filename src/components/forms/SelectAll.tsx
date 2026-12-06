"use client";

/** Ticks or clears every `ids` checkbox in the same form. */
export function SelectAll({ label = "Select all" }: { label?: string }) {
  return (
    <label className="inline-flex min-h-10 items-center gap-2 text-[0.9rem]">
      <input type="checkbox" className="size-4 accent-[var(--accent)]"
        onChange={(e) => e.currentTarget.form?.querySelectorAll<HTMLInputElement>('input[name="ids"]').forEach((box) => { box.checked = e.currentTarget.checked; })} />
      {label}
    </label>
  );
}
