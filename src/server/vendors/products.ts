import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { audit } from "@/server/audit";
import { assertVendorMember, requirePermission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { attributesFor, type AttributeDef } from "@/server/catalogue/queries";
import { asService, one, type Sql } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import { UserError } from "@/server/errors";
import { adminsWith, notify, vendorMembers } from "@/server/notifications/notify";
import { storeImage } from "@/server/storage";
import { checkbox, optionalText, parseForm, text } from "@/server/validation";
import { parseMajor, slugify } from "@/lib/format";

const optInt = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(min).max(max).nullable());

const productSchema = z.object({
  categoryId: z.string().uuid("Choose a category."),
  brandId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  name: text(3, 160, "Product name"),
  sku: z.string().trim().min(1, "Enter your SKU.").max(64).regex(/^[A-Za-z0-9._-]+$/, "Use letters, digits, dots, dashes or underscores."),
  manufacturer: optionalText(120),
  model: optionalText(120),
  shortDescription: text(10, 300, "Short description"),
  description: text(30, 10000, "Description"),
  specifications: z.string().max(5000).optional(),
  sellingMode: z.enum(["fixed", "quote", "both"]),
  requiresFitting: checkbox,
  returnable: checkbox,
  returnWindowDays: optInt(1, 90),
  deliveryDaysMin: optInt(0, 120),
  deliveryDaysMax: optInt(0, 180),
  weightGrams: optInt(1, 1_000_000),
});

/** "Label: value" lines → [{label, value}] */
function parseSpecs(raw: string | undefined) {
  return (raw ?? "")
    .split("\n")
    .map((line) => line.split(/:(.*)/s).map((s) => s.trim()))
    .filter(([label, value]) => label && value)
    .slice(0, 40)
    .map(([label, value]) => ({ label: label.slice(0, 60), value: value.slice(0, 200) }));
}

/** Validate attribute inputs (`attr.<key>`) against the category's schema. */
export function readAttributes(defs: AttributeDef[], data: FormData) {
  const out: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const d of defs) {
    const field = `attr.${d.key}`;
    const raw = d.type === "multi_enum" ? data.getAll(field).map(String).filter(Boolean) : String(data.get(field) ?? "").trim();
    const empty = Array.isArray(raw) ? raw.length === 0 : raw === "";
    if (d.type === "boolean") {
      out[d.key] = /^(on|yes|true|1)$/i.test(String(data.get(field) ?? "").trim());
      continue;
    }
    if (empty) {
      if (d.is_required) errors[field] = `${d.label} is required.`;
      continue;
    }
    if (d.type === "number") {
      const n = Number(raw);
      if (!Number.isFinite(n)) errors[field] = `${d.label} must be a number.`;
      else out[d.key] = n;
    } else if (d.type === "enum") {
      if (!d.options?.includes(raw as string)) errors[field] = `Choose a ${d.label.toLowerCase()} from the list.`;
      else out[d.key] = raw;
    } else if (d.type === "multi_enum") {
      const bad = (raw as string[]).filter((v) => !d.options?.includes(v));
      if (bad.length) errors[field] = `Choose ${d.label.toLowerCase()} from the list.`;
      else out[d.key] = raw;
    } else out[d.key] = (raw as string).slice(0, 200);
  }
  if (Object.keys(errors).length) throw new UserError("Some product details need attention.", errors);
  return out;
}

async function ownProduct(sql: Sql, viewer: Viewer, productId: string) {
  const p = await one<{ id: string; vendor_id: string; store_id: string; approval_status: string; publication_status: string; name: string; selling_mode: string }>(
    sql, "select id, vendor_id, store_id, approval_status, publication_status, name, selling_mode from products where id = $1 for update", [productId]);
  if (!p || !viewer.vendorIds.includes(p.vendor_id)) throw new UserError("Product not found.");
  return p;
}

function priceFields(data: FormData, prefix = "") {
  const priceRaw = String(data.get(`${prefix}price`) ?? "").trim();
  const compareRaw = String(data.get(`${prefix}compareAt`) ?? "").trim();
  const price = priceRaw ? parseMajor(priceRaw) : null;
  const compareAt = compareRaw ? parseMajor(compareRaw) : null;
  if (priceRaw && price == null) throw new UserError("Enter the price as an amount, for example 4500.", { [`${prefix}price`]: "Invalid amount." });
  if (compareRaw && compareAt == null) throw new UserError("Enter the original price as an amount.", { [`${prefix}compareAt`]: "Invalid amount." });
  if (compareAt != null && (price == null || compareAt <= price)) {
    throw new UserError("The original price must be higher than the selling price.", { [`${prefix}compareAt`]: "Must be above the price." });
  }
  return { price, compareAt };
}

/** Create a draft, or edit one. Editing an approved listing's content sends it back for approval. */
export async function saveProduct(viewer: Viewer, vendorId: string, productId: string | null, data: FormData): Promise<string> {
  assertVendorMember(viewer, vendorId);
  const input = parseForm(productSchema, data);
  if (input.deliveryDaysMin != null && input.deliveryDaysMax != null && input.deliveryDaysMax < input.deliveryDaysMin) {
    throw new UserError("Maximum delivery days can't be below the minimum.", { deliveryDaysMax: "Too low." });
  }
  if (input.returnable && input.returnWindowDays == null) throw new UserError("Say how many days customers have to return it.", { returnWindowDays: "Required when returnable." });
  try {
    return await asService(async (sql) => {
      const vendor = await one<{ status: string; store_id: string | null }>(sql, "select v.status, s.id store_id from vendors v left join stores s on s.vendor_id = v.id where v.id = $1", [vendorId]);
      if (vendor?.status !== "approved" || !vendor.store_id) throw new UserError("Your vendor account must be approved before you can list products.");
      const cat = await one<{ id: string }>(sql, "select id from categories where id = $1 and is_active", [input.categoryId]);
      if (!cat) throw new UserError("Choose an active category.", { categoryId: "Invalid category." });
      const attributes = readAttributes(await attributesFor(sql, input.categoryId), data);
      const fields = [input.categoryId, input.brandId ?? null, input.manufacturer, input.model, input.name, input.shortDescription, input.description,
        JSON.stringify(parseSpecs(input.specifications)), JSON.stringify(attributes), input.sellingMode, input.weightGrams, input.requiresFitting,
        input.deliveryDaysMin, input.deliveryDaysMax, input.returnable, input.returnable ? input.returnWindowDays : null];
      if (!productId) {
        const { price, compareAt } = priceFields(data);
        if (input.sellingMode !== "quote" && price == null) throw new UserError("Enter a price, or sell by quotation only.", { price: "Required for direct sales." });
        const stock = Math.max(0, Math.min(1_000_000, Number(data.get("stock") ?? 0) || 0));
        const trackStock = data.get("madeToOrder") !== "on";
        const slug = `${slugify(input.name)}-${randomBytes(3).toString("hex")}`;
        const row = await one<{ id: string }>(
          sql,
          `insert into products (vendor_id, store_id, category_id, brand_id, manufacturer, model, name, short_description, description, specifications,
              attributes, selling_mode, weight_grams, requires_fitting, delivery_days_min, delivery_days_max, returnable, return_window_days, slug, sku)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) returning id`,
          [vendorId, vendor.store_id, ...fields, slug, input.sku],
        );
        const variant = await one<{ id: string }>(
          sql,
          `insert into product_variants (product_id, sku, name, price_minor, compare_at_minor, stock, track_stock, is_default)
           values ($1, $2, 'Standard', $3, $4, $5, $6, true) returning id`,
          [row!.id, input.sku, input.sellingMode === "quote" ? null : price, input.sellingMode === "quote" ? null : compareAt, trackStock ? stock : 0, trackStock],
        );
        if (trackStock && stock > 0) {
          await sql.query("insert into inventory_movements (variant_id, delta, reason, actor_id) values ($1, $2, 'adjustment', $3)", [variant!.id, stock, viewer.id]);
        }
        await audit(sql, { actorId: viewer.id, actorKind: "user", action: "product.created", targetType: "product", targetId: row!.id });
        return row!.id;
      }
      const p = await ownProduct(sql, viewer, productId);
      if (p.vendor_id !== vendorId) throw new UserError("Product not found.");
      const backToReview = p.approval_status === "approved";
      await sql.query(
        `update products set category_id = $2, brand_id = $3, manufacturer = $4, model = $5, name = $6, short_description = $7, description = $8,
            specifications = $9, attributes = $10, selling_mode = $11, weight_grams = $12, requires_fitting = $13, delivery_days_min = $14,
            delivery_days_max = $15, returnable = $16, return_window_days = $17,
            approval_status = case when $18 then 'pending' else approval_status end,
            publication_status = case when $18 then 'unpublished' else publication_status end
         where id = $1`,
        [productId, ...fields, backToReview],
      );
      await audit(sql, { actorId: viewer.id, actorKind: "user", action: backToReview ? "product.edited_resubmitted" : "product.edited", targetType: "product", targetId: productId });
      if (backToReview) await notifyModerators(sql, productId, input.name);
      return productId;
    });
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new UserError("You already have a product with that SKU.", { sku: "SKU already used." });
    throw err;
  }
}

async function notifyModerators(sql: Sql, productId: string, name: string) {
  await notify(sql, await adminsWith(sql, "products.moderate"), {
    template: "admin.product_review", title: "Product to review", body: `${name} is waiting for approval.`, link: `/admin/products/${productId}`,
  });
}

export async function submitForApproval(viewer: Viewer, productId: string): Promise<void> {
  await asService(async (sql) => {
    const p = await ownProduct(sql, viewer, productId);
    if (!["draft", "rejected", "changes_requested"].includes(p.approval_status)) throw new UserError("This product is already submitted or approved.");
    const ready = await one<{ images: number; priced: number }>(
      sql,
      `select (select count(*)::int from product_images where product_id = $1 and moderation = 'approved') images,
              (select count(*)::int from product_variants where product_id = $1 and is_active and price_minor is not null) priced`,
      [productId],
    );
    if (!ready?.images) throw new UserError("Add at least one photo before submitting.");
    if (p.selling_mode !== "quote" && !ready.priced) throw new UserError("Add a price to at least one option, or sell by quotation only.");
    await sql.query("update products set approval_status = 'pending', approval_note = null where id = $1", [productId]);
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "product.submitted", targetType: "product", targetId: productId });
    await notifyModerators(sql, productId, p.name);
  });
}

/** Vendors publish only approved products, and only while their subscription entitles them to sell. */
export async function setPublished(viewer: Viewer, productId: string, publish: boolean): Promise<void> {
  await asService(async (sql) => {
    const p = await ownProduct(sql, viewer, productId);
    if (publish) {
      if (p.approval_status !== "approved") throw new UserError("Only approved products can be published.");
      const ok = await one<{ ok: boolean }>(sql, "select app.vendor_can_sell($1) ok", [p.vendor_id]);
      if (!ok?.ok) throw new UserError("Your subscription isn't active. Pay or renew it to publish products.");
    }
    await sql.query(
      `update products set publication_status = $2, published_at = case when $2 = 'published' then coalesce(published_at, now()) else published_at end where id = $1`,
      [productId, publish ? "published" : "unpublished"],
    );
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: publish ? "product.published" : "product.unpublished", targetType: "product", targetId: productId });
  });
}

export async function archiveProduct(viewer: Viewer, productId: string): Promise<void> {
  await asService(async (sql) => {
    await ownProduct(sql, viewer, productId);
    await sql.query("update products set publication_status = 'archived' where id = $1", [productId]);
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "product.archived", targetType: "product", targetId: productId });
  });
}

// ── Variants and stock ─────────────────────────────────────────────

const variantSchema = z.object({
  name: text(1, 60, "Option name"),
  sku: z.string().trim().min(1, "Enter a SKU.").max(64).regex(/^[A-Za-z0-9._-]+$/, "Use letters, digits, dots, dashes or underscores."),
  isActive: checkbox,
});

export async function saveVariant(viewer: Viewer, productId: string, variantId: string | null, data: FormData): Promise<void> {
  const input = parseForm(variantSchema, data);
  const { price, compareAt } = priceFields(data);
  const trackStock = data.get("madeToOrder") !== "on";
  try {
    await asService(async (sql) => {
      const p = await ownProduct(sql, viewer, productId);
      if (p.selling_mode !== "quote" && price == null) throw new UserError("Enter a price for this option.", { price: "Required." });
      if (variantId) {
        const v = await one(sql, "select 1 from product_variants where id = $1 and product_id = $2", [variantId, productId]);
        if (!v) throw new UserError("Option not found.");
        await sql.query(
          "update product_variants set name = $3, sku = $4, price_minor = $5, compare_at_minor = $6, is_active = $7, track_stock = $8 where id = $1 and product_id = $2",
          [variantId, productId, input.name, input.sku, price, compareAt, input.isActive, trackStock],
        );
      } else {
        await sql.query(
          "insert into product_variants (product_id, name, sku, price_minor, compare_at_minor, is_active, track_stock) values ($1, $2, $3, $4, $5, $6, $7)",
          [productId, input.name, input.sku, price, compareAt, input.isActive, trackStock],
        );
      }
      await audit(sql, { actorId: viewer.id, actorKind: "user", action: variantId ? "variant.updated" : "variant.created", targetType: "product", targetId: productId, after: { ...input, price, compareAt } });
    });
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) throw new UserError("Another option of this product uses that SKU.", { sku: "Already used." });
    throw err;
  }
}

/** Set stock to an absolute count; the difference is recorded as an inventory movement. */
export async function setStock(viewer: Viewer, variantId: string, count: number): Promise<void> {
  if (!Number.isInteger(count) || count < 0 || count > 1_000_000) throw new UserError("Stock must be a whole number, 0 or more.");
  await asService(async (sql) => {
    const v = await one<{ product_id: string; stock: number }>(sql, "select product_id, stock from product_variants where id = $1 for update", [variantId]);
    if (!v) throw new UserError("Option not found.");
    await ownProduct(sql, viewer, v.product_id);
    if (count === v.stock) return;
    await sql.query("update product_variants set stock = $2 where id = $1", [variantId, count]);
    await sql.query("insert into inventory_movements (variant_id, delta, reason, actor_id) values ($1, $2, 'adjustment', $3)", [variantId, count - v.stock, viewer.id]);
  });
}

// ── Images ────────────────────────────────────────────────────────

export async function addProductImage(viewer: Viewer, productId: string, file: File, alt: string): Promise<void> {
  await asService(async (sql) => {
    await ownProduct(sql, viewer, productId);
    const count = await one<{ n: number }>(sql, "select count(*)::int n from product_images where product_id = $1 and moderation = 'approved'", [productId]);
    if ((count?.n ?? 0) >= 10) throw new UserError("A product can have up to 10 photos.");
    const fileId = await storeImage(sql, file, { ownerId: viewer.id, purpose: "product", shape: "square" });
    await sql.query(
      "insert into product_images (product_id, file_id, alt, sort, is_primary) values ($1, $2, $3, $4, $5)",
      [productId, fileId, alt.trim().slice(0, 160), count?.n ?? 0, !count?.n],
    );
  });
}

export async function updateProductImage(viewer: Viewer, imageId: string, op: "primary" | "remove"): Promise<void> {
  await asService(async (sql) => {
    const img = await one<{ product_id: string; is_primary: boolean }>(sql, "select product_id, is_primary from product_images where id = $1", [imageId]);
    if (!img) throw new UserError("Photo not found.");
    await ownProduct(sql, viewer, img.product_id);
    if (op === "primary") {
      await sql.query("update product_images set is_primary = false where product_id = $1", [img.product_id]);
      await sql.query("update product_images set is_primary = true where id = $1", [imageId]);
    } else {
      await sql.query("delete from product_images where id = $1", [imageId]);
      if (img.is_primary) {
        await sql.query(
          "update product_images set is_primary = true where id = (select id from product_images where product_id = $1 and moderation = 'approved' order by sort limit 1)",
          [img.product_id],
        );
      }
    }
  });
}

// ── Moderation ────────────────────────────────────────────────────

export type ProductDecision = "approve" | "request_changes" | "reject";

export async function moderateProduct(productId: string, decision: ProductDecision, note: string | null, opts: { notifyVendor?: boolean } = {}): Promise<void> {
  const admin = await requirePermission("products.moderate");
  if (decision !== "approve" && !note?.trim()) throw new UserError("Tell the vendor what to change.", { note: "Required." });
  await asService(async (sql) => {
    const p = await one<{ approval_status: string; vendor_id: string; name: string; slug: string }>(sql, "select approval_status, vendor_id, name, slug from products where id = $1 for update", [productId]);
    if (!p) throw new UserError("Product not found.");
    if (p.approval_status !== "pending") throw new UserError("Only products awaiting approval can be decided.");
    const status = { approve: "approved", request_changes: "changes_requested", reject: "rejected" }[decision];
    await sql.query("update products set approval_status = $2, approval_note = $3 where id = $1", [productId, status, note]);
    await audit(sql, { actorId: admin.id, action: `product.${decision}`, targetType: "product", targetId: productId, before: { approval_status: p.approval_status }, after: { approval_status: status }, reason: note });
    if (opts.notifyVendor === false) return;
    await notify(sql, await vendorMembers(sql, p.vendor_id), {
      template: `product.${decision}`,
      title: decision === "approve" ? `Approved: ${p.name}` : decision === "reject" ? `Not approved: ${p.name}` : `Changes needed: ${p.name}`,
      body: decision === "approve" ? "You can publish it from your dashboard." : (note ?? ""),
      link: `/vendor/products/${productId}`,
    });
  });
}

/** Admin can take a live product down (e.g. safety concern) without deleting it. */
export async function adminUnpublish(productId: string, reason: string): Promise<void> {
  const admin = await requirePermission("products.moderate");
  if (!reason.trim()) throw new UserError("Give a reason.", { reason: "Required." });
  await asService(async (sql) => {
    const p = await one<{ vendor_id: string; name: string }>(sql, "update products set publication_status = 'unpublished', approval_status = 'changes_requested', approval_note = $2 where id = $1 returning vendor_id, name", [productId, reason]);
    if (!p) throw new UserError("Product not found.");
    await audit(sql, { actorId: admin.id, action: "product.taken_down", targetType: "product", targetId: productId, reason });
    await notify(sql, await vendorMembers(sql, p.vendor_id), { template: "product.taken_down", title: `Unpublished by BMTech: ${p.name}`, body: reason, link: `/vendor/products/${productId}` });
  });
}

// ── Bulk actions ──────────────────────────────────────────────────

export const BULK_MAX = 300;
export interface BulkResult { done: number; skipped: { name: string; reason: string }[] }

const ids = (raw: string[]) => [...new Set(raw.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, BULK_MAX);

async function productNames(list: string[]) {
  const rows = await asService((sql) => sql.query<{ id: string; name: string }>("select id, name from products where id = any($1::uuid[])", [list]));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/**
 * Submit, publish or unpublish several of the vendor's products. Each one goes through the same checks as
 * the single action; any that can't be done are reported with the reason and the rest still go ahead.
 */
export async function bulkVendorProducts(viewer: Viewer, raw: string[], op: "submit" | "publish" | "unpublish"): Promise<BulkResult> {
  const list = ids(raw);
  if (!list.length) throw new UserError("Tick at least one product.");
  const names = await productNames(list);
  const result: BulkResult = { done: 0, skipped: [] };
  for (const id of list) {
    try {
      if (op === "submit") await submitForApproval(viewer, id);
      else await setPublished(viewer, id, op === "publish");
      result.done++;
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      result.skipped.push({ name: names.get(id) ?? "Unknown product", reason: err.message });
    }
  }
  return result;
}

/** Approve several pending products. Vendors get one summary notification instead of one per product. */
export async function bulkApprove(raw: string[]): Promise<BulkResult> {
  await requirePermission("products.moderate");
  const list = ids(raw);
  if (!list.length) throw new UserError("Tick at least one product.");
  const names = await productNames(list);
  const result: BulkResult = { done: 0, skipped: [] };
  const perVendor = new Map<string, number>();
  for (const id of list) {
    try {
      await moderateProduct(id, "approve", null, { notifyVendor: false });
      result.done++;
      const v = await asService((sql) => one<{ vendor_id: string }>(sql, "select vendor_id from products where id = $1", [id]));
      if (v) perVendor.set(v.vendor_id, (perVendor.get(v.vendor_id) ?? 0) + 1);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      result.skipped.push({ name: names.get(id) ?? "Unknown product", reason: err.message });
    }
  }
  await asService(async (sql) => {
    for (const [vendorId, n] of perVendor) {
      await notify(sql, await vendorMembers(sql, vendorId), {
        template: "product.approve",
        title: n === 1 ? "1 product approved" : `${n} products approved`,
        body: "You can publish them from your dashboard.",
        link: "/vendor/products",
      });
    }
  });
  return result;
}

export function bulkMessage(r: BulkResult, verb: string): { ok: true; message: string } | { ok: false; error: string } {
  const head = `${r.done} product${r.done === 1 ? "" : "s"} ${verb}.`;
  if (!r.skipped.length) return { ok: true, message: head };
  const why = r.skipped.slice(0, 15).map((s) => `${s.name}: ${s.reason}`).join(" | ");
  return { ok: false, error: `${head} ${r.skipped.length} skipped: ${why}${r.skipped.length > 15 ? " | …" : ""}` };
}
