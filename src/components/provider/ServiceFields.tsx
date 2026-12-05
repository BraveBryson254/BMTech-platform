import { Checkbox, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { toMajorInput } from "@/lib/format";
import { MODE_LABELS } from "@/server/providers/services";

export type ServiceValues = { category_id: string; name: string; description: string; city: string | null; price_mode: string; price_minor: number | null; duration_minutes: number; booking_requirements: string | null; cancellation_policy: string; delivery_modes: string[] };

export function ServiceFields({ s, categories }: { s?: ServiceValues; categories: { id: string; name: string }[] }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Category" name="categoryId" placeholder="Choose" defaultValue={s?.category_id} options={categories.map((c) => ({ value: c.id, label: c.name }))} required />
        <Input label="Service name" name="name" defaultValue={s?.name} required />
      </div>
      <TextArea label="Description" name="description" rows={5} defaultValue={s?.description} hint="What happens, who it’s for, what to bring." required />
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-medium">Delivered</legend>
        <div className="flex flex-wrap gap-4">{Object.entries(MODE_LABELS).map(([v, l]) => <Checkbox key={v} name="deliveryModes" value={v} label={l} defaultChecked={s ? s.delivery_modes.includes(v) : v === "in_person"} />)}</div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-4">
        <Select label="Pricing" name="priceMode" defaultValue={s?.price_mode ?? "fixed"} options={[{ value: "fixed", label: "Fixed price" }, { value: "both", label: "Fixed, or quote for complex cases" }, { value: "quote", label: "On request only" }]} />
        <Input label="Price (KES)" name="price" inputMode="decimal" defaultValue={toMajorInput(s?.price_minor)} optional />
        <Input label="Duration (minutes)" name="durationMinutes" inputMode="numeric" defaultValue={String(s?.duration_minutes ?? 60)} required />
        <Input label="Town" name="city" defaultValue={s?.city ?? ""} hint="Needed for visits at your practice" />
      </div>
      <TextArea label="Before booking" name="bookingRequirements" rows={2} defaultValue={s?.booking_requirements ?? ""} optional hint="e.g. bring a referral letter or previous X-rays" />
      <TextArea label="Cancellation policy" name="cancellationPolicy" rows={2} defaultValue={s?.cancellation_policy ?? "Free cancellation up to 24 hours before the appointment. Later cancellations are reviewed by BMTech."} required />
    </>
  );
}
