"use client";

import { useMemo, useState } from "react";

const dayFmt = new Intl.DateTimeFormat("en-KE", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Nairobi" });
const timeFmt = new Intl.DateTimeFormat("en-KE", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Nairobi" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" });

/** Pick a day, then a time. Submits `startsAt` as an ISO timestamp; the server re-checks availability. */
export function SlotPicker({ slots }: { slots: string[] }) {
  const byDay = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of slots) { const k = dayKey.format(new Date(s)); m.set(k, [...(m.get(k) ?? []), s]); }
    return [...m.entries()];
  }, [slots]);
  const [day, setDay] = useState(byDay[0]?.[0]);
  const [slot, setSlot] = useState<string>();
  if (!byDay.length) return <p className="text-ink-muted">No open times in the next two weeks. Check back later or message the provider.</p>;
  const times = byDay.find(([k]) => k === day)?.[1] ?? [];
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 font-medium">Choose a time <span className="font-normal text-ink-muted">(Nairobi time)</span></legend>
      <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Day">
        {byDay.map(([k, list]) => (
          <button key={k} type="button" role="radio" aria-checked={k === day} onClick={() => { setDay(k); setSlot(undefined); }}
            className="shrink-0 rounded-[var(--radius-s)] border border-rule px-3 py-2 text-[0.88rem] aria-checked:border-accent aria-checked:bg-surface">
            {dayFmt.format(new Date(list[0]))}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {times.map((t) => (
          <label key={t} className="cursor-pointer rounded-[var(--radius-s)] border border-rule px-2 py-2 text-center text-[0.9rem] has-[:checked]:border-accent has-[:checked]:bg-surface">
            <input type="radio" name="startsAt" value={t} checked={slot === t} onChange={() => setSlot(t)} className="sr-only" required />
            {timeFmt.format(new Date(t))}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
