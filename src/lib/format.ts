import { formatMoney, type CurrencyCode } from "./money";

/** Format integer minor units from the database. */
export function money(amountMinor: number | null | undefined, currency: string): string {
  if (amountMinor == null) return "—";
  return formatMoney(BigInt(Math.round(amountMinor)), currency as CurrencyCode);
}

/** Whole-unit text input ("1,250.50") → minor units, or null when blank/invalid. */
export function parseMajor(input: FormDataEntryValue | null): number | null {
  if (typeof input !== "string") return null;
  const clean = input.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export const toMajorInput = (minor: number | null | undefined) =>
  minor == null ? "" : (minor / 100).toFixed(minor % 100 === 0 ? 0 : 2);

export const discountPercent = (price: number | null, compareAt: number | null) =>
  price != null && compareAt != null && compareAt > price ? Math.round((1 - price / compareAt) * 100) : null;

const dateFmt = new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" });
const dateTimeFmt = new Intl.DateTimeFormat("en-KE", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi",
});
export const fmtDate = (d: Date | string | null | undefined) => (d ? dateFmt.format(new Date(d)) : "—");
export const fmtDateTime = (d: Date | string | null | undefined) => (d ? dateTimeFmt.format(new Date(d)) : "—");

/** "pending_payment" → "Pending payment" */
export const statusLabel = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);

export const imageUrl = (fileId: string | null | undefined, width: 320 | 640 | 1200 = 640) =>
  fileId ? `/media/img/${fileId}/${width}.webp` : null;
