import { describe, expect, it } from "vitest";
import { describePrice, formatMoney, PriceSpecError, taxNote, type PriceSpec } from "@/lib/money";

const kes = (p: Partial<PriceSpec>): PriceSpec => ({ model: "fixed", currency: "KES", provisional: false, ...p });

describe("formatMoney", () => {
  it("formats whole shillings without decimals", () => {
    expect(formatMoney(250000n, "KES")).toBe("KES 2,500");
  });
  it("keeps cents when present", () => {
    expect(formatMoney(250050n, "KES")).toBe("KES 2,500.50");
  });
  it("handles zero and large values without float drift", () => {
    expect(formatMoney(0n, "KES")).toBe("KES 0");
    expect(formatMoney(999999999999n, "KES")).toBe("KES 9,999,999,999.99");
  });
  it("signs negative amounts (refunds, adjustments)", () => {
    expect(formatMoney(-250000n, "KES")).toBe("-KES 2,500");
  });
});

describe("describePrice", () => {
  it("covers all six pricing models", () => {
    expect(describePrice(kes({ amountMinor: 250000n }))).toBe("KES 2,500");
    expect(describePrice(kes({ model: "from", amountMinor: 120000n }))).toBe("From KES 1,200");
    expect(describePrice(kes({ model: "range", amountMinor: 300000n, maxMinor: 450000n }))).toBe("KES 3,000 – 4,500");
    expect(describePrice(kes({ model: "quote" }))).toBe("Price on quotation");
    expect(describePrice(kes({ model: "consultation_first" }))).toBe("Priced after consultation");
    expect(
      describePrice(kes({ model: "deposit_balance", amountMinor: 8000000n, depositMinor: 2400000n })),
    ).toBe("KES 80,000 · KES 24,000 deposit");
  });
  it("rejects an inverted range", () => {
    expect(() => describePrice(kes({ model: "range", amountMinor: 5n, maxMinor: 4n }))).toThrow(PriceSpecError);
  });
  it("rejects a deposit larger than the total", () => {
    expect(() =>
      describePrice(kes({ model: "deposit_balance", amountMinor: 100n, depositMinor: 101n })),
    ).toThrow(PriceSpecError);
  });
  it("rejects a priced model without an amount", () => {
    expect(() => describePrice(kes({ model: "fixed" }))).toThrow(PriceSpecError);
  });
});

describe("taxNote", () => {
  it("says nothing when tax treatment is unknown", () => {
    expect(taxNote(kes({ amountMinor: 1n }))).toBeNull();
  });
  it("labels inclusive and exclusive prices", () => {
    expect(taxNote(kes({ amountMinor: 1n, taxInclusive: true }))).toBe("Includes VAT");
    expect(taxNote(kes({ amountMinor: 1n, taxInclusive: false }))).toBe("Excludes VAT");
  });
});
