import { Checkbox, Input, Select, TextArea } from "@/components/forms/ActionForm";
import type { AttributeDef } from "@/server/catalogue/queries";

export interface ProductValues {
  name?: string; sku?: string; brand_id?: string | null; manufacturer?: string | null; model?: string | null;
  short_description?: string; description?: string; specifications?: { label: string; value: string }[];
  attributes?: Record<string, unknown>; selling_mode?: string; requires_fitting?: boolean; returnable?: boolean;
  return_window_days?: number | null; delivery_days_min?: number | null; delivery_days_max?: number | null; weight_grams?: number | null;
}

/** Shared product details form fields; attribute inputs follow the category's schema. */
export function ProductFields({ v = {}, attributes, brands, isNew }: { v?: ProductValues; attributes: AttributeDef[]; brands: { id: string; name: string }[]; isNew: boolean }) {
  const attr = (k: string) => v.attributes?.[k];
  return (
    <>
      <Input label="Product name" name="name" defaultValue={v.name} required />
      <div className="grid gap-5 sm:grid-cols-2">
        <Input label="SKU" name="sku" defaultValue={v.sku} readOnly={!isNew} hint={isNew ? "Your own stock code." : "Can't be changed after creation."} required />
        <Select label="Brand" name="brandId" defaultValue={v.brand_id ?? ""} options={brands.map((b) => ({ value: b.id, label: b.name }))} placeholder="No brand / not listed" />
        <Input label="Manufacturer" name="manufacturer" defaultValue={v.manufacturer ?? ""} optional />
        <Input label="Model" name="model" defaultValue={v.model ?? ""} optional />
      </div>
      <TextArea label="Short description" name="shortDescription" defaultValue={v.short_description} hint="One or two sentences shown in search results." required />
      <TextArea label="Full description" name="description" defaultValue={v.description} className="min-h-48" required />
      {attributes.length > 0 && (
        <fieldset className="grid gap-5 rounded-[var(--radius-m)] border border-rule p-4">
          <legend className="px-1 font-semibold">Category details</legend>
          {attributes.map((a) => {
            const name = `attr.${a.key}`;
            const label = `${a.label}${a.unit ? ` (${a.unit})` : ""}`;
            if (a.type === "boolean") return <Checkbox key={a.key} name={name} label={a.label} defaultChecked={attr(a.key) === true} />;
            if (a.type === "enum") return <Select key={a.key} label={label} name={name} defaultValue={String(attr(a.key) ?? "")} options={(a.options ?? []).map((o) => ({ value: o, label: o }))} placeholder="Choose…" optional={!a.is_required} />;
            if (a.type === "multi_enum") {
              const sel = (attr(a.key) as string[] | undefined) ?? [];
              return (
                <fieldset key={a.key} className="grid gap-1.5">
                  <legend className="mb-1 text-[0.92rem] font-semibold">{label}{!a.is_required && <span className="font-normal text-ink-muted"> (optional)</span>}</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {(a.options ?? []).map((o) => <label key={o} className="flex items-center gap-2 text-[0.93rem]"><input type="checkbox" name={name} value={o} defaultChecked={sel.includes(o)} className="size-4 accent-[var(--accent)]" />{o}</label>)}
                  </div>
                </fieldset>
              );
            }
            return <Input key={a.key} label={label} name={name} type={a.type === "number" ? "number" : "text"} step="any" defaultValue={attr(a.key) == null ? "" : String(attr(a.key))} optional={!a.is_required} />;
          })}
        </fieldset>
      )}
      <TextArea label="Other specifications" name="specifications" optional hint="One per line, as Label: value." defaultValue={(v.specifications ?? []).map((s) => `${s.label}: ${s.value}`).join("\n")} />
      <Select label="How customers buy it" name="sellingMode" defaultValue={v.selling_mode ?? "fixed"} options={[{ value: "fixed", label: "Buy now at a fixed price" }, { value: "both", label: "Buy now, or request a quotation" }, { value: "quote", label: "Quotation only (custom devices)" }]} />
      <div className="grid gap-5 sm:grid-cols-3">
        <Input label="Delivery from (days)" name="deliveryDaysMin" type="number" min={0} defaultValue={v.delivery_days_min ?? ""} optional />
        <Input label="Delivery up to (days)" name="deliveryDaysMax" type="number" min={0} defaultValue={v.delivery_days_max ?? ""} optional />
        <Input label="Weight (g)" name="weightGrams" type="number" min={1} defaultValue={v.weight_grams ?? ""} optional />
      </div>
      <Checkbox name="requiresFitting" label="Needs fitting or assessment by a professional" defaultChecked={v.requires_fitting} />
      <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
        <Checkbox name="returnable" label="Returnable" defaultChecked={v.returnable} />
        <Input label="Return window (days)" name="returnWindowDays" type="number" min={1} max={90} defaultValue={v.return_window_days ?? ""} optional />
      </div>
    </>
  );
}
