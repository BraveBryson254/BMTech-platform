import { describe, expect, it } from "vitest";
import { DIVISIONS, getDivision } from "@/lib/divisions";

describe("divisions", () => {
  it("defines the six approved divisions with unique slugs and routes", () => {
    expect(DIVISIONS).toHaveLength(6);
    expect(new Set(DIVISIONS.map((d) => d.slug)).size).toBe(6);
    expect(new Set(DIVISIONS.map((d) => d.href)).size).toBe(6);
    for (const d of DIVISIONS) expect(d.href).toBe(`/${d.slug}`);
  });
  it("uses the Knowledge Hub tagline from the corporate profile", () => {
    expect(getDivision("knowledge").tagline).toBe("Knowledge that empowers. Innovation that transforms.");
  });
  it("gives every division at least one non-empty, duplicate-free service group", () => {
    for (const d of DIVISIONS) {
      expect(d.services.length, d.slug).toBeGreaterThan(0);
      const items = d.services.flatMap((g) => g.items);
      expect(items.length, d.slug).toBeGreaterThan(0);
      expect(new Set(items).size, d.slug).toBe(items.length);
    }
  });
  it("carries the licensing notes on clinical and electrical services", () => {
    const notes = (slug: Parameters<typeof getDivision>[0]) => getDivision(slug).services.map((g) => g.note ?? "").join(" ");
    expect(notes("healthcare")).toMatch(/qualified and licensed/);
    expect(notes("mobility")).toMatch(/qualified and licensed/);
    expect(notes("electrical")).toMatch(/applicable licensing/);
    expect(notes("forex-academy")).toMatch(/not investment advice/);
  });
  it("uses light themes only for Healthcare and Knowledge", () => {
    const light = DIVISIONS.filter((d) => d.theme === "light").map((d) => d.slug).sort();
    expect(light).toEqual(["healthcare", "knowledge"]);
  });
});
