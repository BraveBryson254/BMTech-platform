import { describe, expect, it } from "vitest";
import { DIVISIONS } from "@/lib/divisions";
import { PLATFORM } from "@/lib/platform";

describe("platform layer", () => {
  it("defines the marketplace and professional services with routes that don't clash with divisions", () => {
    expect(PLATFORM.map((p) => p.href)).toEqual(["/shop", "/services"]);
    const divisionRoutes = new Set(DIVISIONS.map((d) => d.href));
    for (const p of PLATFORM) expect(divisionRoutes.has(p.href)).toBe(false);
  });
  it("supports both direct purchases and quotations in the marketplace", () => {
    const items = PLATFORM[0].services.flatMap((g) => g.items);
    expect(items).toContain("Fixed-price product purchases");
    expect(items).toContain("Request-for-quotation (RFQ) services");
  });
});
