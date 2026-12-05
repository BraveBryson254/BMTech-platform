import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Resolves the colour tokens in globals.css per division and checks WCAG 2.2 AA pairs. */
const css = readFileSync(new URL("../../src/app/globals.css", import.meta.url), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Missing block ${selector}`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const root = block(":root");
const scope = (division?: string) => {
  const vars = { ...root, ...(division ? block(`[data-division="${division}"]`) : {}) };
  const resolve = (v: string): string => {
    const ref = v.match(/^var\((--[\w-]+)\)$/);
    return ref ? resolve(vars[ref[1]]) : v;
  };
  return (name: string) => resolve(vars[name]);
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const themes = [undefined, "healthcare", "mobility", "technology-ai", "electrical", "forex-academy", "knowledge"];

describe.each(themes)("contrast: %s", (division) => {
  const t = scope(division);
  it("body text on surfaces ≥ 4.5:1", () => {
    for (const s of ["--surface", "--surface-raised"]) {
      expect(ratio(t("--ink"), t(s))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t("--ink-muted"), t(s))).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("primary button label on accent ≥ 4.5:1", () => {
    expect(ratio(t("--accent-ink"), t("--accent"))).toBeGreaterThanOrEqual(4.5);
  });
  it("accent as text or UI on surface ≥ 3:1", () => {
    expect(ratio(t("--accent"), t("--surface"))).toBeGreaterThanOrEqual(3);
  });
});
