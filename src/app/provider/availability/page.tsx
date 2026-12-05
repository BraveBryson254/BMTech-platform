import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle } from "@/components/app/Panel";
import { ActionForm, Checkbox, Input, TextArea } from "@/components/forms/ActionForm";
import { asService } from "@/server/db";
import { requireProviderPage } from "@/server/providers/queries";
import { availabilityAction } from "../actions";

export const metadata: Metadata = { title: "Opening hours · Provider", robots: { index: false } };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

async function Hours() {
  const { provider } = await requireProviderPage("/provider/availability");
  const { rules, closed } = await asService(async (sql) => ({
    rules: await sql.query<{ weekday: number; start: string; end: string }>("select weekday, to_char(start_time, 'HH24:MI') start, to_char(end_time, 'HH24:MI') \"end\" from availability_rules where provider_id = $1", [provider.id]),
    closed: await sql.query<{ d: string }>("select on_date::text d from availability_exceptions where provider_id = $1 and on_date >= current_date order by on_date", [provider.id]),
  }));
  return (
    <ActionForm action={availabilityAction} submit="Save opening hours">
      <p className="text-[0.9rem] text-ink-muted">Times are Nairobi time. Customers can book slots the length of each service inside these hours, at least two hours ahead.</p>
      <div className="grid gap-3">
        {DAYS.map((name, d) => {
          const r = rules.find((x) => x.weekday === d);
          return (
            <div key={d} className="grid items-end gap-3 sm:grid-cols-[160px_1fr_1fr]">
              <Checkbox name={`day${d}`} label={name} defaultChecked={!!r} />
              <Input label="Opens" name={`start${d}`} type="time" defaultValue={r?.start ?? "08:00"} />
              <Input label="Closes" name={`end${d}`} type="time" defaultValue={r?.end ?? "17:00"} />
            </div>
          );
        })}
      </div>
      <TextArea label="Closed dates" name="closedDates" rows={2} defaultValue={closed.map((c) => c.d).join(", ")} optional hint="YYYY-MM-DD, separated by commas" />
    </ActionForm>
  );
}

export default function AvailabilityPage() {
  return <><PageTitle>Opening hours</PageTitle><Suspense fallback={<p className="text-ink-muted">Loading…</p>}><Hours /></Suspense></>;
}
