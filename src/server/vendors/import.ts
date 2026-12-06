import "server-only";
import type { Viewer } from "@/server/auth/session";
import { asService } from "@/server/db";
import { UserError } from "@/server/errors";
import { saveProduct } from "./products";

/**
 * Bulk-create draft products from a CSV (one row per product, KES prices).
 * Each row goes through the same validation as the "Add a product" form and is saved on its own,
 * so one bad row never blocks the rest. Photos are added afterwards on each draft.
 */

export const IMPORT_COLUMNS = [
  "category", "name", "sku", "short_description", "description", "price_kes", "original_price_kes", "stock",
  "made_to_order", "selling_mode", "manufacturer", "model", "specifications", "requires_fitting",
  "returnable", "return_days", "delivery_days_min", "delivery_days_max", "weight_grams",
] as const;
const REQUIRED = ["category", "name", "sku", "short_description", "description"] as const;
const MAX_ROWS = 300;

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  return rows;
}

const yes = (v: string | undefined) => /^(y|yes|true|1)$/i.test((v ?? "").trim());

export interface ImportReport {
  created: { row: number; name: string; id: string }[];
  failed: { row: number; name: string; error: string }[];
}

export async function importProducts(viewer: Viewer, vendorId: string, csv: string): Promise<ImportReport> {
  const [header, ...body] = parseCsv(csv);
  if (!header) throw new UserError("The file is empty.");
  const cols = header.map((h) => h.trim().toLowerCase());
  const missing = REQUIRED.filter((c) => !cols.includes(c));
  if (missing.length) throw new UserError(`The file is missing these columns: ${missing.join(", ")}. Start from the template.`);
  if (body.length === 0) throw new UserError("The file has a header row but no products.");
  if (body.length > MAX_ROWS) throw new UserError(`Import up to ${MAX_ROWS} products at a time.`);

  const categories = new Map(
    (await asService((sql) => sql.query<{ id: string; slug: string }>("select id, slug from categories where is_active")))
      .map((c) => [c.slug, c.id]),
  );

  const report: ImportReport = { created: [], failed: [] };
  for (const [i, cells] of body.entries()) {
    const rowNo = i + 2; // spreadsheet row number, counting the header
    const get = (c: string) => (cells[cols.indexOf(c)] ?? "").trim();
    const name = get("name") || "(no name)";
    try {
      const categoryId = categories.get(get("category").toLowerCase());
      if (!categoryId) throw new UserError(`Unknown category "${get("category")}". Use a category code from the list.`);
      const price = get("price_kes").replace(/,/g, "");
      const data = new FormData();
      const set = (k: string, v: string | undefined) => { if (v) data.set(k, v); };
      set("categoryId", categoryId);
      set("name", get("name"));
      set("sku", get("sku"));
      set("shortDescription", get("short_description"));
      set("description", get("description"));
      set("sellingMode", get("selling_mode").toLowerCase() || (price ? "fixed" : "quote"));
      set("price", price);
      set("compareAt", get("original_price_kes").replace(/,/g, ""));
      set("stock", get("stock") || "0");
      set("manufacturer", get("manufacturer"));
      set("model", get("model"));
      set("specifications", get("specifications").split(";").map((s) => s.trim()).filter(Boolean).join("\n"));
      set("returnWindowDays", get("return_days"));
      set("deliveryDaysMin", get("delivery_days_min"));
      set("deliveryDaysMax", get("delivery_days_max"));
      set("weightGrams", get("weight_grams"));
      if (yes(get("made_to_order"))) data.set("madeToOrder", "on");
      if (yes(get("requires_fitting"))) data.set("requiresFitting", "on");
      if (yes(get("returnable"))) data.set("returnable", "on");
      // Category-specific details: any column named attr.<key>, e.g. attr.side = left.
      cols.forEach((c, j) => {
        if (!c.startsWith("attr.")) return;
        const v = (cells[j] ?? "").trim();
        if (!v) return;
        for (const part of v.split(";").map((s) => s.trim()).filter(Boolean)) data.append(c, part);
      });
      const id = await saveProduct(viewer, vendorId, null, data);
      report.created.push({ row: rowNo, name, id });
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      const detail = err.fieldErrors ? Object.entries(err.fieldErrors).map(([k, v]) => `${k}: ${v}`).join("; ") : "";
      report.failed.push({ row: rowNo, name, error: detail ? `${err.message} (${detail})` : err.message });
    }
  }
  return report;
}
