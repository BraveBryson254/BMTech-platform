import { Input } from "@/components/forms/ActionForm";

export type Address = { recipient?: string; phone?: string; line1?: string; line2?: string | null; city?: string; region?: string | null };

export function AddressFields({ a, name }: { a: Address | null; name?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Input label="Recipient name" name="recipient" defaultValue={a?.recipient ?? name ?? ""} autoComplete="name" required />
      <Input label="Phone" name="phone" type="tel" defaultValue={a?.phone ?? ""} autoComplete="tel" required />
      <Input label="Address" name="line1" defaultValue={a?.line1 ?? ""} autoComplete="address-line1" required className="sm:col-span-2" />
      <Input label="Apartment, floor or directions" name="line2" defaultValue={a?.line2 ?? ""} optional className="sm:col-span-2" />
      <Input label="Town or city" name="city" defaultValue={a?.city ?? ""} autoComplete="address-level2" required />
      <Input label="County" name="region" defaultValue={a?.region ?? ""} optional />
    </div>
  );
}
