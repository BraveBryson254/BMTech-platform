"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/forms/ActionForm";
import { addToCartAction } from "@/app/cart/actions";

export interface VariantOption {
  id: string;
  label: string;
  priceText: string;
  compareText: string | null;
  available: boolean;
  stockText: string;
}

export function AddToCart({ variants, back, quoteHref }: { variants: VariantOption[]; back: string; quoteHref: string | null }) {
  const [state, action] = useActionState(addToCartAction, { ok: true });
  const [selected, setSelected] = useState(variants.find((v) => v.available)?.id ?? variants[0]?.id);
  const current = variants.find((v) => v.id === selected);
  if (!current) return null;
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="back" value={back} />
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="font-display text-[length:var(--text-step-2)] font-semibold">{current.priceText}</span>
        {current.compareText && <s className="text-ink-muted">{current.compareText}</s>}
      </div>
      {variants.length > 1 ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[0.9rem] font-semibold">Option</legend>
          <div className="flex flex-wrap gap-2">
            {variants.map((v) => (
              <label key={v.id} className="cursor-pointer rounded-full border border-rule px-4 py-2 text-[0.92rem] has-[:checked]:border-accent has-[:checked]:bg-surface-raised has-[:disabled]:opacity-50">
                <input type="radio" name="variantId" value={v.id} checked={selected === v.id} onChange={() => setSelected(v.id)} disabled={!v.available} className="sr-only" />
                {v.label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <input type="hidden" name="variantId" value={current.id} />
      )}
      <p className="text-[0.9rem] text-ink-muted">{current.stockText}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-[0.85rem] font-semibold">
          Quantity
          <input type="number" name="quantity" min={1} max={99} defaultValue={1} className="h-12 w-24 rounded-[var(--radius-s)] border border-rule bg-surface-sunken px-3 text-ink" />
        </label>
        {current.available ? <SubmitButton label="Add to cart" /> : <span className="min-h-12 content-center font-semibold text-ink-muted">Unavailable</span>}
        {quoteHref && <Link href={quoteHref} className="inline-flex min-h-12 items-center rounded-full border border-rule px-6 font-semibold hover:border-accent">Request a quote</Link>}
      </div>
      <p role="status" aria-live="polite" className={state.ok ? "text-[0.92rem]" : "text-[0.92rem] text-[#ff8a8a]"}>
        {state.ok ? state.message && <>{state.message} <Link href="/cart" className="font-semibold underline">View cart</Link></> : state.error}
      </p>
    </form>
  );
}
