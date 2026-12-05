import "server-only";
import { createSubscription } from "@/server/subscriptions";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission, type Permission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, one, type Sql } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import { UserError } from "@/server/errors";
import { adminsWith, notify, vendorMembers } from "@/server/notifications/notify";
import { getSetting } from "@/server/settings";
import { storeImage, storePrivateDocument } from "@/server/storage";
import { countryCode, email, optionalText, parseForm, phone, text } from "@/server/validation";
import { parseMajor, slugify } from "@/lib/format";
import { rateLimit } from "@/server/rate-limit";

export const DOCUMENT_LABELS: Record<string, string> = {
  identity: "National ID or passport of the owner",
  business_registration: "Business registration certificate",
  tax: "KRA PIN certificate",
  other: "Other supporting document",
};

const applicationSchema = z
  .object({
    sellerType: z.enum(["individual", "business"], { message: "Choose individual or business." }),
    legalName: text(2, 160, "Legal name"),
    tradingName: text(2, 80, "Store name"),
    email,
    phone,
    country: countryCode,
    city: text(2, 80, "Town or city"),
    area: optionalText(120),
    street: optionalText(200),
    description: text(30, 2000, "Description"),
    registrationNumber: optionalText(60),
    taxPin: optionalText(30),
  })
  .refine((v) => v.sellerType === "individual" || !!v.registrationNumber, {
    path: ["registrationNumber"],
    message: "Businesses must give their registration number.",
  })
  // KRA PINs are a letter, nine digits and a letter (A… for individuals, P… for companies). Format only: not checked with KRA.
  .refine((v) => v.country !== "KE" || !v.taxPin || /^[AP]\d{9}[A-Z]$/.test(v.taxPin.toUpperCase().replace(/\s/g, "")), {
    path: ["taxPin"],
    message: "A KRA PIN looks like A123456789B.",
  })
  .transform((v) => ({ ...v, taxPin: v.taxPin ? v.taxPin.toUpperCase().replace(/\s/g, "") : v.taxPin }));

async function saveDocuments(sql: Sql, vendorId: string, ownerId: string, data: FormData, required: string[]) {
  const fieldErrors: Record<string, string> = {};
  const uploads: { kind: string; file: File }[] = [];
  for (const kind of [...required, "tax", "other"]) {
    const file = data.get(`doc_${kind}`);
    if (file instanceof File && file.size > 0) uploads.push({ kind, file });
    else if (required.includes(kind)) fieldErrors[`doc_${kind}`] = "Upload this document.";
  }
  if (Object.keys(fieldErrors).length) throw new UserError("Some required documents are missing.", fieldErrors);
  for (const u of uploads) {
    const fileId = await storePrivateDocument(sql, u.file, { ownerId, purpose: `vendor_${u.kind}` });
    const expires = String(data.get(`expires_${u.kind}`) ?? "");
    if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || new Date(expires) <= new Date())) throw new UserError("Please check the highlighted fields.", { [`expires_${u.kind}`]: "Use a future date, or leave empty if it doesn't expire." });
    await sql.query("insert into vendor_documents (vendor_id, kind, file_id, expires_on) values ($1, $2, $3, $4)", [vendorId, u.kind, fileId, expires || null]);
    await sql.query("update vendors set documents_expired_at = null where id = $1", [vendorId]);
  }
}

/** Submit (or, after "changes requested", resubmit) a vendor application. */
export async function submitVendorApplication(viewer: Viewer, data: FormData): Promise<string> {
  await rateLimit(`vendor-apply:${viewer.id}`, 5, 86400);
  const input = parseForm(applicationSchema, data);
  const docs = await asService((sql) => getSetting(sql, "verification.vendor_documents"));
  return asService(async (sql) => {
    const country = await one<{ is_active: boolean }>(sql, "select is_active from countries where code = $1", [input.country]);
    if (!country?.is_active) throw new UserError("BMTech isn't open to vendors in that country yet.", { country: "Not available yet." });
    const existing = await one<{ id: string; status: string }>(sql, "select id, status from vendors where owner_user_id = $1", [viewer.id]);
    if (existing && existing.status !== "changes_requested") {
      throw new UserError(existing.status === "rejected" ? "Your application was declined. Contact BMTech support to discuss it." : "You already have a vendor account.");
    }
    const address = JSON.stringify({ city: input.city, area: input.area, street: input.street });
    const values = [input.sellerType, input.legalName, input.tradingName, input.email, input.phone, input.country, address, input.description, input.registrationNumber, input.taxPin];
    let vendorId: string;
    if (existing) {
      vendorId = existing.id;
      await sql.query(
        `update vendors set seller_type = $2, legal_name = $3, trading_name = $4, email = $5, phone = $6, country = $7, address = $8,
                description = $9, registration_number = $10, tax_pin = $11, status = 'pending_review', status_reason = null where id = $1`,
        [vendorId, ...values],
      );
      const have = (await sql.query<{ kind: string }>("select distinct kind from vendor_documents where vendor_id = $1", [vendorId])).map((r) => r.kind);
      await saveDocuments(sql, vendorId, viewer.id, data, docs[input.sellerType].filter((k) => !have.includes(k)));
    } else {
      const row = await one<{ id: string }>(
        sql,
        `insert into vendors (owner_user_id, seller_type, legal_name, trading_name, email, phone, country, address, description, registration_number, tax_pin)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
        [viewer.id, ...values],
      );
      vendorId = row!.id;
      await sql.query("insert into vendor_members (vendor_id, user_id, role) values ($1, $2, 'owner')", [vendorId, viewer.id]);
      await saveDocuments(sql, vendorId, viewer.id, data, docs[input.sellerType]);
    }
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: existing ? "vendor.resubmitted" : "vendor.applied", targetType: "vendor", targetId: vendorId });
    await notify(sql, await adminsWith(sql, "vendors.review"), {
      template: "admin.vendor_review",
      title: "Vendor application to review",
      body: `${input.tradingName} (${input.sellerType}) is waiting for review.`,
      link: `/admin/vendors/${vendorId}`,
    });
    await notify(sql, viewer.id, {
      template: "vendor.received",
      title: "Application received",
      body: "BMTech will review your documents. You'll be notified of the decision.",
      link: "/vendor",
    });
    return vendorId;
  });
}

export type VendorDecision = "approve" | "request_changes" | "reject" | "suspend" | "reinstate";
const NEXT_STATUS: Record<VendorDecision, { from: string[]; to: string }> = {
  approve: { from: ["pending_review"], to: "approved" },
  request_changes: { from: ["pending_review"], to: "changes_requested" },
  reject: { from: ["pending_review", "changes_requested"], to: "rejected" },
  suspend: { from: ["approved"], to: "suspended" },
  reinstate: { from: ["suspended"], to: "approved" },
};

async function uniqueStoreSlug(sql: Sql, name: string): Promise<string> {
  const base = slugify(name) || "store";
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    if (!(await one(sql, "select 1 from stores where slug = $1", [slug]))) return slug;
  }
  throw new Error("Could not allocate a store slug.");
}

/** Admin decision on a vendor. Approval opens a store and a subscription awaiting first payment. */
export async function decideVendor(vendorId: string, decision: VendorDecision, reason: string | null): Promise<void> {
  const perm: Permission = "vendors.review";
  const admin = await requirePermission(perm);
  if (decision !== "approve" && decision !== "reinstate" && !reason?.trim()) {
    throw new UserError("Give a reason; the vendor will see it.", { reason: "Required for this decision." });
  }
  await asService(async (sql) => {
    const v = await one<{ status: string; trading_name: string; description: string; email: string; phone: string }>(
      sql, "select status, trading_name, description, email, phone from vendors where id = $1 for update", [vendorId]);
    if (!v) throw new UserError("Vendor not found.");
    const rule = NEXT_STATUS[decision];
    if (!rule.from.includes(v.status)) throw new UserError(`A vendor that is ${v.status.replace(/_/g, " ")} can't be moved that way.`);
    await sql.query("update vendors set status = $2, status_reason = $3, reviewed_by = $4, reviewed_at = now() where id = $1", [vendorId, rule.to, reason, admin.id]);
    if (decision === "approve") {
      if (!(await one(sql, "select 1 from stores where vendor_id = $1", [vendorId]))) {
        await sql.query(
          "insert into stores (vendor_id, slug, name, description, contact_email, contact_phone) values ($1, $2, $3, $4, $5, $6)",
          [vendorId, await uniqueStoreSlug(sql, v.trading_name), v.trading_name, v.description, v.email, v.phone],
        );
      }
      await createSubscription(sql, { kind: "vendor", id: vendorId });
    }
    await audit(sql, { actorId: admin.id, action: `vendor.${decision}`, targetType: "vendor", targetId: vendorId, before: { status: v.status }, after: { status: rule.to }, reason });
    const messages: Record<VendorDecision, { title: string; body: string }> = {
      approve: { title: "Your vendor account is approved", body: "Set up your store and pay the monthly subscription to start listing products." },
      request_changes: { title: "Changes needed on your application", body: reason ?? "" },
      reject: { title: "Vendor application declined", body: reason ?? "" },
      suspend: { title: "Your store is suspended", body: `${reason ?? ""} Your products are hidden until this is resolved. Your data is kept.` },
      reinstate: { title: "Your store is reinstated", body: "Your listings are visible again if your subscription is active." },
    };
    await notify(sql, await vendorMembers(sql, vendorId), { template: `vendor.${decision}`, ...messages[decision], link: "/vendor" });
  });
}

const storeSchema = z.object({
  name: text(2, 80, "Store name"),
  description: text(20, 2000, "Description"),
  contactEmail: email,
  contactPhone: phone,
  returnPolicy: optionalText(2000),
  shippingPolicy: optionalText(2000),
  deliveryFee: z.string().optional(),
});

export async function updateStore(viewer: Viewer, vendorId: string, data: FormData, images: { logo?: File; cover?: File }) {
  if (!viewer.vendorIds.includes(vendorId)) throw new UserError("You can't edit this store.");
  const input = parseForm(storeSchema, data);
  const fee = input.deliveryFee?.trim() ? parseMajor(input.deliveryFee) : 0;
  if (fee == null) throw new UserError("Enter the delivery fee as an amount, for example 350.", { deliveryFee: "Invalid amount." });
  await asService(async (sql) => {
    const logo = images.logo?.size ? await storeImage(sql, images.logo, { ownerId: viewer.id, purpose: "store_logo", shape: "square" }) : null;
    const cover = images.cover?.size ? await storeImage(sql, images.cover, { ownerId: viewer.id, purpose: "store_cover", shape: "cover" }) : null;
    try {
      await sql.query(
        `update stores set name = $2, description = $3, contact_email = $4, contact_phone = $5, return_policy = $6, shipping_policy = $7,
                delivery_fee_minor = $8, logo_file_id = coalesce($9, logo_file_id), cover_file_id = coalesce($10, cover_file_id) where vendor_id = $1`,
        [vendorId, input.name, input.description, input.contactEmail, input.contactPhone, input.returnPolicy, input.shippingPolicy, fee, logo, cover],
      );
    } catch (err) {
      if (pgCode(err) === PG.uniqueViolation) throw new UserError("That store name is taken.");
      throw err;
    }
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "store.updated", targetType: "vendor", targetId: vendorId });
  });
}

/**
 * Document expiry: reminders 30 and 7 days ahead; once a required document has expired with no newer copy,
 * the vendor and the review team are told and the vendor is flagged for review. Nothing is deleted, and suspension
 * stays a human decision.
 */
export async function runVendorDocumentExpiry(): Promise<{ reminded: number; expired: number }> {
  return asService(async (sql) => {
    const soon = await sql.query<{ id: string; vendor_id: string; kind: string; expires_on: string }>(
      `select d.id, d.vendor_id, d.kind, d.expires_on::text from vendor_documents d
        where d.expires_on in (current_date + 30, current_date + 7) and (d.reminded_at is null or d.reminded_at < current_date)
          and not exists (select 1 from vendor_documents n where n.vendor_id = d.vendor_id and n.kind = d.kind and n.created_at > d.created_at)`);
    for (const d of soon) {
      await notify(sql, await vendorMembers(sql, d.vendor_id), { template: "document.expiring", title: `${DOCUMENT_LABELS[d.kind] ?? d.kind} expires on ${d.expires_on}`, body: "Upload the renewed document to keep selling without interruption.", link: "/vendor/settings" });
      await sql.query("update vendor_documents set reminded_at = now() where id = $1", [d.id]);
    }
    const lapsed = await sql.query<{ vendor_id: string; trading_name: string }>(
      `update vendors v set documents_expired_at = now() where v.status = 'approved' and v.documents_expired_at is null and exists (
         select 1 from vendor_documents d where d.vendor_id = v.id and d.expires_on < current_date
            and not exists (select 1 from vendor_documents n where n.vendor_id = d.vendor_id and n.kind = d.kind and n.created_at > d.created_at))
       returning v.id vendor_id, v.trading_name`);
    for (const v of lapsed) {
      await notify(sql, await vendorMembers(sql, v.vendor_id), { template: "document.expired", title: "A verification document has expired", body: "Upload the current version. BMTech will review your account.", link: "/vendor/settings" });
      await notify(sql, await adminsWith(sql, "vendors.review"), { template: "document.expired", title: `${v.trading_name}: document expired`, body: "Review the vendor and decide whether to suspend.", link: `/admin/vendors/${v.vendor_id}` });
    }
    return { reminded: soon.length, expired: lapsed.length };
  });
}
