import { z } from "zod";
import { UserError } from "@/server/errors";

/** Parse form data against a schema; field-level messages become a UserError. */
export function parseForm<T extends z.ZodType>(schema: T, input: FormData | Record<string, unknown>): z.infer<T> {
  const raw = input instanceof FormData ? formToObject(input) : input;
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".");
    fieldErrors[key] ??= issue.message;
  }
  throw new UserError("Please check the highlighted fields.", fieldErrors);
}

function formToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("$ACTION")) continue;
    if (k.endsWith("[]")) {
      const key = k.slice(0, -2);
      const list = out[key] as unknown[] | undefined;
      if (list) list.push(v);
      else out[key] = [v];
    } else out[k] = v;
  }
  return out;
}

const trimmed = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`);
export const text = (min: number, max: number, label = "This") =>
  trimmed(max).min(min, min <= 1 ? `${label} is required.` : `${label} needs at least ${min} characters.`);
export const optionalText = (max: number) =>
  trimmed(max).transform((v) => (v === "" ? null : v)).nullable().optional().transform((v) => v ?? null);

export const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
/** Kenyan and international numbers, normalised to E.164. */
export const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ""))
  .transform((v) => (/^0[17]\d{8}$/.test(v) ? `+254${v.slice(1)}` : v))
  .refine((v) => /^\+[1-9]\d{7,14}$/.test(v), "Enter a phone number like +254 7XX XXX XXX.");
export const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
export const uuid = z.string().uuid("Invalid reference.");
export const countryCode = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Choose a country.");
export const intIn = (min: number, max: number, label = "Value") =>
  z.coerce.number({ message: `${label} must be a number.` }).int(`${label} must be a whole number.`).min(min, `${label} must be at least ${min}.`).max(max, `${label} must be at most ${max}.`);
