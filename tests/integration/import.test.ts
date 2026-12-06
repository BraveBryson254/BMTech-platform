import { describe, expect, it } from "vitest";
import { asService } from "@/server/db";
import { importProducts, parseCsv } from "@/server/vendors/import";
import { makeVendor } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

const HEADER = "category,name,sku,short_description,description,price_kes,original_price_kes,stock,made_to_order,specifications";

describe("CSV parsing", () => {
  it("handles quotes, commas, newlines and a BOM", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi""\nthere"\r\n\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"\nthere']]);
  });
});

describe("product import", () => {
  it("creates drafts with KES prices and stock, and reports bad rows without stopping", async () => {
    const vendor = await makeVendor();
    const viewer = await actAs(vendor.ownerId);
    const csv = [
      HEADER,
      `ankle-foot-orthoses,Solid AFO polypropylene,AFO-PP-1,Custom moulded solid ankle-foot orthosis.,"Made from a cast of the leg, in 4 mm polypropylene, with a padded calf band.","12,500",15000,4,,Material: polypropylene; Thickness: 4 mm`,
      `no-such-category,Mystery item,MYS-1,A short description here.,A long enough description for validation to pass.,100,,1,,`,
      `ankle-foot-orthoses,Made to order AFO,AFO-MTO-1,Fitted after assessment at the clinic.,Fabricated to the patient's measurements after a clinical assessment.,,,,yes,`,
    ].join("\n");
    const report = await importProducts(viewer, vendor.id, csv);
    expect(report.created.map((c) => c.row)).toEqual([2, 4]);
    expect(report.failed).toHaveLength(1);
    expect(report.failed[0]).toMatchObject({ row: 3, error: expect.stringMatching(/Unknown category/) });

    const rows = await asService((sql) =>
      sql.query<{ name: string; selling_mode: string; approval_status: string; price_minor: number | null; compare_at_minor: number | null; stock: number; track_stock: boolean; specifications: { label: string }[] }>(
        `select p.name, p.selling_mode, p.approval_status, v.price_minor, v.compare_at_minor, v.stock, v.track_stock, p.specifications
         from products p join product_variants v on v.product_id = p.id where p.vendor_id = $1 order by p.name desc`,
        [vendor.id],
      ),
    );
    expect(rows[0]).toMatchObject({ name: "Solid AFO polypropylene", selling_mode: "fixed", price_minor: 1_250_000, compare_at_minor: 1_500_000, stock: 4, track_stock: true });
    expect(rows[0]!.specifications.map((s) => s.label)).toEqual(["Material", "Thickness"]);
    expect(rows[1]).toMatchObject({ name: "Made to order AFO", selling_mode: "quote", price_minor: null, track_stock: false });
    expect(rows.every((r) => r.approval_status !== "approved")).toBe(true);
  });

  it("rejects a file without the required columns, and other vendors' imports", async () => {
    const vendor = await makeVendor();
    const viewer = await actAs(vendor.ownerId);
    await expect(importProducts(viewer, vendor.id, "name,price_kes\nX,1")).rejects.toThrow(/missing these columns/);
    const other = await makeVendor();
    await expect(importProducts(viewer, other.id, `${HEADER}\nankle-foot-orthoses,A,B,cccccccccccc,dddddddddddddddddddddddddddddddd,1,,1,,`)).rejects.toThrow();
  });
});
