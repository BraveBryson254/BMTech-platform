import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONTACT, FOUNDER, QUALIFICATIONS, SOCIAL, whatsappUrl } from "@/content/company";

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sourceFiles(p) : /\.(tsx?|css)$/.test(f) ? [p] : [];
  });

describe("company content", () => {
  it("never gives the founder a title the profile does not support", () => {
    for (const file of sourceFiles("src")) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/\bDr\.? Bryson|\bDoctor Bryson/);
    }
    expect(FOUNDER.name).toBe("Bryson Brave Nyungu");
  });

  it("keeps Forex study separate from qualifications", () => {
    const forex = QUALIFICATIONS.find((q) => q.area.startsWith("Financial markets"));
    expect(forex?.credentials).toEqual([]);
    expect(forex?.note).toMatch(/not academic qualifications or professional regulatory licences/);
  });

  it("formats contact details for tel: and mailto: links", () => {
    expect(CONTACT.phoneE164).toMatch(/^\+254\d{9}$/);
    expect(CONTACT.phoneDisplay.replaceAll(" ", "")).toBe(CONTACT.phoneE164);
    expect(CONTACT.email).toMatch(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/);
    expect(CONTACT.whatsappDisplay.replaceAll(" ", "")).toBe(CONTACT.whatsappE164);
    expect(whatsappUrl()).toBe("https://wa.me/254101509728");
  });

  it("links social profiles over https without share-tracking parameters", () => {
    for (const s of SOCIAL) {
      const url = new URL(s.url);
      expect(url.protocol).toBe("https:");
      expect(url.search).toBe("");
    }
  });
});
