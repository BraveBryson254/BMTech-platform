import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { assertVendorMember } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { decryptJson, encryptJson } from "@/server/crypto";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { notify, vendorMembers } from "@/server/notifications/notify";
import { productCommission } from "@/server/commission";
import { decideRoute } from "@/server/payments/routing";
import { createIntent, startCheckout } from "@/server/payments/intents";
import { getSetting } from "@/server/settings";
import { deleteStoredFile, storePrivateDocument } from "@/server/storage";
import { checkbox, optionalText, parseForm, text } from "@/server/validation";
import { money, parseMajor } from "@/lib/format";
import { rateLimit } from "@/server/rate-limit";

export const MAX_VENDORS = 3;
export const MAX_DOCUMENTS = 3;
const ACTIVE_REQUEST = ["submitted", "quoted", "clarification_requested"];

const num = (min: number, max: number, label: string) =>
  z.preprocess((v) => (v === "" || v == null ? undefined : Number(v)), z.number({ message: `${label} must be a number.` }).min(min, `${label} looks too small.`).max(max, `${label} looks too large.`).optional());

const requestSchema = z.object({
  title: text(4, 120, "Title"),
  requirements: text(10, 5000, "Requirements"),
  preferredContact: z.enum(["email", "phone", "whatsapp"], { message: "Choose how vendors should contact you." }),
  categoryId: z.string().uuid("Choose a category.").optional().or(z.literal("").transform(() => undefined)),
  productId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  side: z.enum(["", "left", "right", "both"]).optional(),
  heightCm: num(30, 250, "Height"),
  weightKg: num(2, 300, "Weight"),
  measurements: optionalText(2000),
  healthConsent: checkbox,
});
export type Measurements = { side?: string; heightCm?: number; weightKg?: number; notes?: string };

/**
 * A customer asks one or more vendors for a price. Measurements and documents are health data:
 * they need explicit consent, are encrypted, and only reach the vendors chosen here.
 */
export async function createQuoteRequest(viewer: Viewer, data: FormData): Promise<string> {
  await rateLimit(`quote:${viewer.id}`, 10, 86400);
  const input = parseForm(requestSchema, data);
  const vendorIds = [...new Set(data.getAll("vendorIds").map(String).filter(Boolean))];
  const files = data.getAll("documents").filter((f): f is File => f instanceof File && f.size > 0);
  const measurements: Measurements = { side: input.side || undefined, heightCm: input.heightCm, weightKg: input.weightKg, notes: input.measurements ?? undefined };
  const hasHealth = files.length > 0 || Object.values(measurements).some((v) => v !== undefined);
  if (hasHealth && !input.healthConsent) throw new UserError("Confirm that the chosen vendors may see your measurements and documents.", { healthConsent: "Required when sharing health information." });
  if (files.length > MAX_DOCUMENTS) throw new UserError(`Attach up to ${MAX_DOCUMENTS} documents.`, { documents: `Up to ${MAX_DOCUMENTS}.` });

  return asService(async (sql) => {
    let categoryId = input.categoryId ?? null;
    if (input.productId) {
      const p = await one<{ vendor_id: string; category_id: string; visible: boolean }>(sql, "select vendor_id, category_id, app.product_visible(p) visible from products p where id = $1", [input.productId]);
      if (!p?.visible) throw new UserError("That product isn't available any more.");
      vendorIds.splice(0, vendorIds.length, p.vendor_id);
      categoryId = p.category_id;
    }
    if (!categoryId) throw new UserError("Choose a category.", { categoryId: "Required." });
    if (!vendorIds.length) throw new UserError("Choose at least one vendor.", { vendorIds: "Required." });
    if (vendorIds.length > MAX_VENDORS) throw new UserError(`Choose up to ${MAX_VENDORS} vendors.`, { vendorIds: `Up to ${MAX_VENDORS}.` });
    const ok = await sql.query<{ id: string }>("select id from vendors where id = any($1::uuid[]) and app.vendor_can_sell(id) and not ($2 = any(select user_id from vendor_members m where m.vendor_id = vendors.id))", [vendorIds, viewer.id]);
    if (ok.length !== vendorIds.length) throw new UserError("One of the chosen vendors can't take requests right now. Choose again.", { vendorIds: "Choose again." });

    const g = (await one<{ id: string; number: string }>(
      sql,
      `insert into commerce.quote_groups (customer_id, product_id, category_id, title, requirements, preferred_contact, has_health_data)
       values ($1, $2, $3, $4, $5, $6, $7) returning id, number`,
      [viewer.id, input.productId ?? null, categoryId, input.title, input.requirements, input.preferredContact, hasHealth],
    ))!;
    if (Object.values(measurements).some((v) => v !== undefined)) {
      await sql.query("insert into clinical.quote_measurements (group_id, data_encrypted) values ($1, $2)", [g.id, encryptJson(measurements)]);
    }
    const retention = await getSetting(sql, "quotes.document_retention_days");
    for (const f of files) {
      const fileId = await storePrivateDocument(sql, f, { ownerId: viewer.id, purpose: "quote_health_document" });
      await sql.query("insert into clinical.documents (group_id, file_id, label, uploaded_by, delete_after) values ($1, $2, $3, $4, now() + make_interval(days => $5))",
        [g.id, fileId, f.name.slice(0, 120) || "Document", viewer.id, retention]);
    }
    for (const vendorId of vendorIds) {
      await sql.query("insert into commerce.quote_requests (group_id, vendor_id) values ($1, $2)", [g.id, vendorId]);
      await notify(sql, await vendorMembers(sql, vendorId), { template: "quote.requested", title: `New quotation request ${g.number}`, body: input.title, link: "/vendor/quotes" });
    }
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "quote.requested", targetType: "quote_group", targetId: g.id, after: { vendors: vendorIds.length, health: hasHealth, documents: files.length } });
    return g.id;
  });
}

async function requestForVendor(sql: Sql, viewer: Viewer, requestId: string) {
  const r = await one<{ vendor_id: string; status: string; group_id: string; number: string; customer_id: string; title: string }>(
    sql,
    `select r.vendor_id, r.status, r.group_id, g.number, g.customer_id, g.title from commerce.quote_requests r join commerce.quote_groups g on g.id = r.group_id
      where r.id = $1 for update of r`,
    [requestId],
  );
  if (!r) throw new UserError("Request not found.");
  assertVendorMember(viewer, r.vendor_id);
  return r;
}

/** Health measurements for a vendor still handling the request; every read is logged. */
export async function readMeasurements(viewer: Viewer, requestId: string): Promise<Measurements | null> {
  return asService(async (sql) => {
    const r = await one<{ group_id: string; vendor_id: string; status: string; customer_id: string }>(
      sql, "select r.group_id, r.vendor_id, r.status, g.customer_id from commerce.quote_requests r join commerce.quote_groups g on g.id = r.group_id where r.id = $1", [requestId]);
    if (!r) return null;
    const isCustomer = r.customer_id === viewer.id;
    if (!isCustomer && !(viewer.vendorIds.includes(r.vendor_id) && [...ACTIVE_REQUEST, "accepted"].includes(r.status))) return null;
    const m = await one<{ data_encrypted: Buffer }>(sql, "select data_encrypted from clinical.quote_measurements where group_id = $1", [r.group_id]);
    if (!m) return null;
    await sql.query("insert into clinical.access_log (group_id, user_id, action) values ($1, $2, 'view_measurements')", [r.group_id, viewer.id]);
    return decryptJson<Measurements>(Buffer.from(m.data_encrypted));
  });
}

const quoteSchema = z.object({
  amount: z.string(), delivery: z.string().optional(),
  validDays: z.coerce.number().int().min(1, "At least a day.").max(90, "Up to 90 days."),
  leadTimeDays: z.coerce.number().int().min(0).max(365, "Up to a year."),
  notes: text(10, 4000, "What's included"),
});

/** Send a price. A new quote replaces the vendor's previous one (kept as history). */
export async function sendQuote(viewer: Viewer, requestId: string, data: FormData): Promise<void> {
  const input = parseForm(quoteSchema, data);
  const amount = parseMajor(input.amount);
  const delivery = parseMajor(input.delivery ?? "") ?? 0;
  if (!amount || amount <= 0) throw new UserError("Enter the price.", { amount: "Required." });
  await asService(async (sql) => {
    const r = await requestForVendor(sql, viewer, requestId);
    if (!ACTIVE_REQUEST.includes(r.status)) throw new UserError("This request is closed.");
    if (!(await one(sql, "select 1 where app.vendor_can_sell($1)", [r.vendor_id]))) throw new UserError("Your store can't send quotes while its subscription is inactive.");
    const currency = await getSetting(sql, "market.default_currency");
    const prev = await one<{ version: number }>(sql, "update commerce.quotes set status = 'superseded' where request_id = $1 and status = 'active' returning version", [requestId]);
    const last = await one<{ v: number }>(sql, "select coalesce(max(version), 0)::int v from commerce.quotes where request_id = $1", [requestId]);
    await sql.query(
      `insert into commerce.quotes (request_id, vendor_id, version, amount_minor, delivery_minor, currency, valid_until, lead_time_days, notes, created_by)
       values ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7), $8, $9, $10)`,
      [requestId, r.vendor_id, last!.v + 1, amount, delivery, currency, input.validDays, input.leadTimeDays, input.notes, viewer.id],
    );
    await sql.query("update commerce.quote_requests set status = 'quoted' where id = $1", [requestId]);
    await notify(sql, r.customer_id, { template: "quote.received", title: `${prev ? "Updated quote" : "New quote"} for ${r.number}`, body: `${money(amount + delivery, currency)} — ${r.title}`, link: `/account/quotes/${r.group_id}` });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "quote.sent", targetType: "quote_request", targetId: requestId, after: { amount, delivery, version: last!.v + 1 } });
  });
}

export async function declineRequest(viewer: Viewer, requestId: string, reason: string): Promise<void> {
  if (reason.trim().length < 5) throw new UserError("Tell the customer why.", { reason: "Required." });
  await asService(async (sql) => {
    const r = await requestForVendor(sql, viewer, requestId);
    if (!ACTIVE_REQUEST.includes(r.status)) throw new UserError("This request is closed.");
    await sql.query("update commerce.quote_requests set status = 'declined' where id = $1", [requestId]);
    await sql.query("update commerce.quotes set status = 'withdrawn' where request_id = $1 and status = 'active'", [requestId]);
    await sql.query("insert into commerce.quote_messages (request_id, author_id, body) values ($1, $2, $3)", [requestId, viewer.id, `Declined: ${reason.trim()}`]);
    await notify(sql, r.customer_id, { template: "quote.declined", title: `A vendor declined ${r.number}`, body: reason.trim(), link: `/account/quotes/${r.group_id}` });
  });
}

/** A message in one vendor's thread. Either party; the vendor can mark it as a request for clarification. */
export async function postMessage(viewer: Viewer, requestId: string, body: string, askClarification = false): Promise<void> {
  const text = body.trim();
  if (!text || text.length > 4000) throw new UserError("Write a message (up to 4,000 characters).", { body: "Required." });
  await asService(async (sql) => {
    const r = await one<{ vendor_id: string; status: string; group_id: string; number: string; customer_id: string }>(
      sql, "select r.vendor_id, r.status, r.group_id, g.number, g.customer_id from commerce.quote_requests r join commerce.quote_groups g on g.id = r.group_id where r.id = $1 for update of r", [requestId]);
    const isVendor = !!r && viewer.vendorIds.includes(r.vendor_id);
    if (!r || (!isVendor && r.customer_id !== viewer.id)) throw new UserError("Request not found.");
    if (![...ACTIVE_REQUEST, "accepted"].includes(r.status)) throw new UserError("This conversation is closed.");
    await sql.query("insert into commerce.quote_messages (request_id, author_id, body) values ($1, $2, $3)", [requestId, viewer.id, text]);
    if (isVendor && askClarification && r.status !== "accepted") await sql.query("update commerce.quote_requests set status = 'clarification_requested' where id = $1", [requestId]);
    if (isVendor) await notify(sql, r.customer_id, { template: "quote.message", title: `Message about ${r.number}`, body: text.slice(0, 200), link: `/account/quotes/${r.group_id}` });
    else await notify(sql, await vendorMembers(sql, r.vendor_id), { template: "quote.message", title: `Customer replied on ${r.number}`, body: text.slice(0, 200), link: `/vendor/quotes/${requestId}` });
  });
}

/**
 * Accept a quote: creates an order for exactly the quoted amount and sends the customer to pay.
 * Other vendors are released only once payment is confirmed (see the order payment handler).
 */
export async function acceptQuote(viewer: Viewer, quoteId: string, data: FormData): Promise<string> {
  const { addressSchema } = await import("@/server/orders/checkout");
  const address = parseForm(addressSchema, data);
  const intent = await asService(async (sql) => {
    const q = await one<{ request_id: string; vendor_id: string; amount_minor: number; delivery_minor: number; currency: string; valid_until: Date; status: string; customer_id: string; group_id: string; group_status: string; category_id: string; number: string }>(
      sql,
      `select q.request_id, q.vendor_id, q.amount_minor, q.delivery_minor, q.currency, q.valid_until, q.status, g.customer_id, g.id group_id, g.status group_status, g.category_id, g.number
         from commerce.quotes q join commerce.quote_requests r on r.id = q.request_id join commerce.quote_groups g on g.id = r.group_id
        where q.id = $1 for update of g`,
      [quoteId],
    );
    if (!q || q.customer_id !== viewer.id) throw new UserError("Quote not found.");
    if (q.status !== "active" || q.group_status !== "open") throw new UserError("This quote can no longer be accepted.");
    if (q.valid_until <= new Date()) throw new UserError("This quote has expired. Ask the vendor for an updated one.");
    if (!(await one(sql, "select 1 where app.vendor_can_sell($1)", [q.vendor_id]))) throw new UserError("This vendor can't take orders right now.");
    // Re-use an unpaid order for this quote instead of creating duplicates.
    const open = await one<{ id: string; total_minor: number }>(sql, "select id, total_minor from commerce.orders where quote_id = $1 and status = 'pending_payment' and expires_at > now()", [quoteId]);
    if (open) return createIntent(sql, { purpose: "order", purposeId: open.id, userId: viewer.id, amountMinor: open.total_minor, currency: q.currency, route: await decideRoute(sql, "order_quote") });

    const windowMinutes = await getSetting(sql, "orders.payment_window_minutes");
    const order = (await one<{ id: string; number: string }>(
      sql,
      `insert into commerce.orders (customer_id, email, phone, shipping_address, currency, subtotal_minor, delivery_minor, total_minor, source, quote_id, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'quote', $9, now() + make_interval(mins => $10)) returning id, number`,
      [viewer.id, viewer.email, address.phone, JSON.stringify(address), q.currency, q.amount_minor, q.delivery_minor, q.amount_minor + q.delivery_minor, quoteId, windowMinutes],
    ))!;
    const c = await productCommission(sql, { vendorId: q.vendor_id, categoryId: q.category_id, amountMinor: q.amount_minor, quotation: true });
    await sql.query(
      `insert into commerce.vendor_orders (order_id, vendor_id, number, subtotal_minor, delivery_minor, commission_minor, vendor_net_minor, commission_rule_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [order.id, q.vendor_id, `${order.number}-1`, q.amount_minor, q.delivery_minor, c.minor, q.amount_minor + q.delivery_minor - c.minor, c.ruleId],
    );
    await sql.query("insert into commerce.order_events (order_id, to_status, actor_id, note) values ($1, 'pending_payment', $2, $3)", [order.id, viewer.id, `From quotation ${q.number}`]);
    return createIntent(sql, { purpose: "order", purposeId: order.id, userId: viewer.id, amountMinor: q.amount_minor + q.delivery_minor, currency: q.currency, route: await decideRoute(sql, "order_quote") });
  });
  return startCheckout(intent, viewer.email);
}

/** Called inside the order payment transaction when a quotation order is paid. */
export async function finaliseAcceptedQuote(sql: Sql, quoteId: string): Promise<void> {
  const q = await one<{ request_id: string; group_id: string; number: string }>(
    sql, "update commerce.quotes q set status = 'accepted' from commerce.quote_requests r join commerce.quote_groups g on g.id = r.group_id where q.id = $1 and r.id = q.request_id returning q.request_id, g.id group_id, g.number", [quoteId]);
  if (!q) return;
  await sql.query("update commerce.quote_requests set status = 'accepted' where id = $1", [q.request_id]);
  await sql.query("update commerce.quote_groups set status = 'accepted' where id = $1", [q.group_id]);
  const others = await sql.query<{ id: string; vendor_id: string }>(
    "update commerce.quote_requests set status = 'rejected' where group_id = $1 and id <> $2 and status = any($3::text[]) returning id, vendor_id", [q.group_id, q.request_id, ACTIVE_REQUEST]);
  for (const o of others) {
    await sql.query("update commerce.quotes set status = 'rejected' where request_id = $1 and status = 'active'", [o.id]);
    await notify(sql, await vendorMembers(sql, o.vendor_id), { template: "quote.not_chosen", title: `${q.number}: customer chose another offer`, body: "Thank you for quoting. The request is closed and its health information is no longer available to you.", link: `/vendor/quotes/${o.id}` });
  }
}

export async function cancelQuoteGroup(viewer: Viewer, groupId: string): Promise<void> {
  await asService(async (sql) => {
    const g = await one(sql, "update commerce.quote_groups set status = 'cancelled' where id = $1 and customer_id = $2 and status = 'open' returning id", [groupId, viewer.id]);
    if (!g) throw new UserError("Only open requests can be cancelled.");
    const reqs = await sql.query<{ id: string; vendor_id: string }>("update commerce.quote_requests set status = 'cancelled' where group_id = $1 and status = any($2::text[]) returning id, vendor_id", [groupId, ACTIVE_REQUEST]);
    for (const r of reqs) {
      await sql.query("update commerce.quotes set status = 'withdrawn' where request_id = $1 and status = 'active'", [r.id]);
      await notify(sql, await vendorMembers(sql, r.vendor_id), { template: "quote.cancelled", title: "A quotation request was cancelled", body: "The customer cancelled the request.", link: `/vendor/quotes/${r.id}` });
    }
  });
}

/** Expire stale quotes, and purge health documents and measurements past retention. */
export async function runQuoteMaintenance(now = new Date()): Promise<{ expired: number; purged: number }> {
  const expired = await asService(async (sql) => {
    const rows = await sql.query<{ request_id: string }>("update commerce.quotes set status = 'expired' where status = 'active' and valid_until <= $1 returning request_id", [now]);
    for (const r of rows) await sql.query("update commerce.quote_requests set status = 'expired' where id = $1 and status = 'quoted'", [r.request_id]);
    return rows.length;
  });
  const due = await asService((sql) => sql.query<{ id: string; group_id: string; file_id: string; storage_key: string }>(
    "select d.id, d.group_id, d.file_id, f.storage_key from clinical.documents d join files f on f.id = d.file_id where d.delete_after <= $1 limit 500", [now]));
  for (const d of due) {
    await deleteStoredFile(d.storage_key, "private");
    await asService(async (sql) => {
      await sql.query("insert into clinical.access_log (document_id, group_id, user_id, action) select $1, $2, g.customer_id, 'purge' from commerce.quote_groups g where g.id = $2", [d.id, d.group_id]);
      await sql.query("delete from clinical.documents where id = $1", [d.id]);
      await sql.query("update files set deleted_at = now() where id = $1", [d.file_id]);
    });
  }
  // Measurements follow the same retention, counted from the request date.
  const measurements = await asService(async (sql) => {
    const days = await getSetting(sql, "quotes.document_retention_days");
    const rows = await sql.query<{ group_id: string }>(
      "delete from clinical.quote_measurements m using commerce.quote_groups g where g.id = m.group_id and g.created_at <= $1::timestamptz - make_interval(days => $2) returning m.group_id", [now, days]);
    for (const r of rows) await sql.query("insert into clinical.access_log (group_id, user_id, action) select $1, customer_id, 'purge' from commerce.quote_groups where id = $1", [r.group_id]);
    return rows.length;
  });
  return { expired, purged: due.length + measurements };
}
