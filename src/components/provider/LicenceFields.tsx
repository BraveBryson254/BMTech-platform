import { Input } from "@/components/forms/ActionForm";

export function LicenceFields({ regulator, optional }: { regulator?: string | null; optional?: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Input label="Regulator (as printed on the licence)" name="regulatorName" defaultValue={regulator && !/to be confirmed/i.test(regulator) ? regulator : ""} required={!optional} optional={optional} className="sm:col-span-2" />
      <Input label="Professional registration number" name="licenceNumber" required={!optional} optional={optional} />
      <Input label="Practising licence number" name="practisingNumber" optional hint="If different from the registration number" />
      <Input label="Specialty" name="specialty" optional hint="e.g. lower-limb prosthetics, paediatric physiotherapy" />
      <Input label="Licence document" name="licenceDocument" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required={!optional} optional={optional} hint="PDF or photo, up to 10 MB. Stored encrypted." />
      <Input label="Issued on" name="issuedOn" type="date" required={!optional} optional={optional} />
      <Input label="Expires on" name="expiresOn" type="date" required={!optional} optional={optional} />
    </div>
  );
}
