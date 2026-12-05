"use client";

import { useState } from "react";
import { ActionForm, TextArea } from "@/components/forms/ActionForm";
import type { ActionResult } from "@/server/errors";

/** Pick a decision, give a reason where one is needed, confirm. */
export function DecisionForm({ action, hidden, options, reasonName = "reason", reasonLabel = "Reason (shown to them)" }: {
  action: (prev: ActionResult, data: FormData) => Promise<ActionResult>;
  hidden: Record<string, string>;
  options: { value: string; label: string; needsReason?: boolean }[];
  reasonName?: string;
  reasonLabel?: string;
}) {
  const [choice, setChoice] = useState(options[0]?.value);
  const needs = options.find((o) => o.value === choice)?.needsReason;
  if (!options.length) return null;
  return (
    <ActionForm action={action} submit="Record decision">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-semibold">Decision</legend>
        {options.map((o) => (
          <label key={o.value} className="flex items-center gap-2">
            <input type="radio" name="decision" value={o.value} checked={choice === o.value} onChange={() => setChoice(o.value)} className="accent-[var(--accent)]" />
            {o.label}
          </label>
        ))}
      </fieldset>
      <TextArea label={reasonLabel} name={reasonName} optional={!needs} required={needs} />
    </ActionForm>
  );
}
