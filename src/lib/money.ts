/**
 * Money helpers. Amounts are always integer minor units (KES cents);
 * never floats. Formatting is display-only and never feeds back into totals.
 */

export type CurrencyCode = "KES" | "USD" | "EUR" | "GBP";

export const MINOR_UNITS: Record<CurrencyCode, number> = {
  KES: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
};

export type PricingModel =
  | "fixed"
  | "from"
  | "range"
  | "quote"
  | "consultation_first"
  | "deposit_balance";

export interface PriceSpec {
  model: PricingModel;
  currency: CurrencyCode;
  /** Base, starting or minimum amount in minor units. */
  amountMinor?: bigint;
  /** Upper bound for ranges, in minor units. */
  maxMinor?: bigint;
  /** Deposit for deposit-plus-balance, in minor units. */
  depositMinor?: bigint;
  /** True until the founder confirms the price. */
  provisional: boolean;
  /** Whether VAT is included in the displayed amount; undefined = not stated. */
  taxInclusive?: boolean;
}

export function formatMoney(
  amountMinor: bigint,
  currency: CurrencyCode,
  locale = "en-KE",
): string {
  if (amountMinor < 0n) {
    return `-${formatMoney(-amountMinor, currency, locale)}`;
  }
  const digits = MINOR_UNITS[currency];
  const factor = 10n ** BigInt(digits);
  const major = amountMinor / factor;
  const minor = amountMinor % factor;
  const majorText = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(major);
  const minorText =
    minor === 0n ? "" : `.${minor.toString().padStart(digits, "0")}`;
  return `${currency} ${majorText}${minorText}`;
}

export class PriceSpecError extends Error {}

function required(value: bigint | undefined, field: string): bigint {
  if (value === undefined) {
    throw new PriceSpecError(`Price is missing ${field}.`);
  }
  if (value < 0n) {
    throw new PriceSpecError(`Price ${field} cannot be negative.`);
  }
  return value;
}

/** Human-readable price line for a pricing model. */
export function describePrice(spec: PriceSpec): string {
  const { currency } = spec;
  switch (spec.model) {
    case "fixed":
      return formatMoney(required(spec.amountMinor, "amount"), currency);
    case "from":
      return `From ${formatMoney(required(spec.amountMinor, "amount"), currency)}`;
    case "range": {
      const min = required(spec.amountMinor, "amount");
      const max = required(spec.maxMinor, "maximum");
      if (max < min) {
        throw new PriceSpecError("Price range maximum is below its minimum.");
      }
      return `${formatMoney(min, currency)} – ${formatMoney(max, currency).replace(`${currency} `, "")}`;
    }
    case "quote":
      return "Price on quotation";
    case "consultation_first":
      return "Priced after consultation";
    case "deposit_balance": {
      const total = required(spec.amountMinor, "amount");
      const deposit = required(spec.depositMinor, "deposit");
      if (deposit > total) {
        throw new PriceSpecError("Deposit is larger than the total.");
      }
      return `${formatMoney(total, currency)} · ${formatMoney(deposit, currency)} deposit`;
    }
  }
}

export function taxNote(spec: PriceSpec): string | null {
  if (spec.model === "quote" || spec.model === "consultation_first") return null;
  if (spec.taxInclusive === true) return "Includes VAT";
  if (spec.taxInclusive === false) return "Excludes VAT";
  return null;
}
