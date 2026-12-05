import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { assertProviderMember, requirePermission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { adminsWith, notify, providerMembers } from "@/server/notifications/notify";
import { optionalText, parseForm, text } from "@/server/validation";
import { parseMajor, slugify } from "@/lib/format";

const MODES = ["in_person", "at_customer", "online", "hybrid"] as const;
export const MODE_LABELS: Record<(typeof MODES)[number], string> = { in_person: "At the practice", at_customer: "At your home or site", online: "Online", hybrid: "Hybrid" };

const serviceSchema = z.object({
  categoryId: z.string().uuid("Choose a category."),
  name: text(3, 140, "Service name"),
  description: text(30, 5000, "Description"),
  city: optionalText(80),
  priceMode: z.enum(["fixed", "quote", "both"], { message: "Choose how it's priced." }),
  price: z.string().optional(),
  durationMinutes: z.coerce.number().int().min(10, "At least 10 minutes.").max(600, "Up to 10 hours."),
  bookingRequirements: optionalText(1000),
  cancellationPolicy: text(10, 1000, "Cancellation policy"),
});

/** Create or edit a service. Content changes go back to moderation; regulated status follows the profession's licence rule. */
export async function saveService(viewer: Viewer, providerId: string, serviceId: string | null, data: FormData): Promise<string> {
  assertProviderMember(viewer, providerId);
  const input = parseForm(serviceSchema, data);
  const modes = data.getAll("deliveryModes").map(String).filter((m): m is (typeof MODES)[number] => (MODES as readonly string[]).includes(m));
  if (!modes.length) throw new UserError("Choose at least one way you deliver this service.", { deliveryModes: "Required." });
  const price = input.priceMode === "quote" ? null : parseMajor(input.price ?? "");
  if (input.priceMode !== "quote" && (price == null || price <= 0)) throw new UserError("Enter the price.", { price: "Required for fixed pricing." });
  if (modes.some((m) => m !== "online") && !input.city) throw new UserError("Say which town you serve.", { city: "Required for in-person services." });
  return asService(async (sql) => {
    const p = await one<{ profession_id: string; country: string; verification_status: string }>(sql, "select profession_id, country, verification_status from providers where id = $1", [providerId]);
    if (!p || ["rejected", "suspended"].includes(p.verification_status)) throw new UserError("Your profile can't publish services right now.");
    const cat = await one<{ profession_id: string | null }>(sql, "select profession_id from service_categories where id = $1 and is_active", [input.categoryId]);
    if (!cat) throw new UserError("Choose a category.", { categoryId: "Required." });
    if (cat.profession_id && cat.profession_id !== p.profession_id) throw new UserError("That category belongs to a different profession.", { categoryId: "Choose one for your profession." });
    const rule = await one<{ licence_required: boolean }>(sql, "select licence_required from licence_rules where profession_id = $1 and country = $2", [p.profession_id, p.country]);
    const regulated = !!rule?.licence_required;
    const values = [input.categoryId, input.name, input.description, modes, input.city ?? null, input.priceMode, price, input.durationMinutes, input.bookingRequirements ?? null, input.cancellationPolicy, regulated];
    let id: string;
    if (serviceId) {
      const row = await one<{ id: string }>(
        sql,
        `update services set category_id = $3, name = $4, description = $5, delivery_modes = $6, city = $7, price_mode = $8, price_minor = $9, duration_minutes = $10,
                booking_requirements = $11, cancellation_policy = $12, regulated = $13, approval_status = 'pending', approval_note = null
          where id = $1 and provider_id = $2 returning id`, [serviceId, providerId, ...values]);
      if (!row) throw new UserError("Service not found.");
      id = row.id;
    } else {
      let slug = slugify(input.name);
      while (await one(sql, "select 1 from services where slug = $1", [slug])) slug = `${slugify(input.name)}-${Math.random().toString(36).slice(2, 6)}`;
      id = (await one<{ id: string }>(
        sql,
        `insert into services (provider_id, slug, category_id, name, description, delivery_modes, city, price_mode, price_minor, duration_minutes, booking_requirements, cancellation_policy, regulated)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`, [providerId, slug, ...values]))!.id;
    }
    await notify(sql, await adminsWith(sql, "services.moderate"), { template: "service.review", title: `Service to review: ${input.name}`, body: regulated ? "Regulated service (licence required)." : "Unregulated service.", link: "/admin/services" });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: serviceId ? "service.updated" : "service.created", targetType: "service", targetId: id });
    return id;
  });
}

export async function setServiceActive(viewer: Viewer, serviceId: string, active: boolean): Promise<void> {
  await asService(async (sql) => {
    const s = await one<{ provider_id: string }>(sql, "select provider_id from services where id = $1", [serviceId]);
    if (!s) throw new UserError("Service not found.");
    assertProviderMember(viewer, s.provider_id);
    await sql.query("update services set is_active = $2 where id = $1", [serviceId, active]);
  });
}

export async function moderateService(serviceId: string, decision: "approve" | "reject", note: string | null): Promise<void> {
  const admin = await requirePermission("services.moderate");
  if (decision === "reject" && !note?.trim()) throw new UserError("Give a reason; the provider will see it.", { note: "Required." });
  await asService(async (sql) => {
    const s = await one<{ provider_id: string; name: string }>(
      sql, "update services set approval_status = $2, approval_note = $3 where id = $1 and approval_status = 'pending' returning provider_id, name", [serviceId, decision === "approve" ? "approved" : "rejected", note]);
    if (!s) throw new UserError("This service isn't waiting for review.");
    await notify(sql, await providerMembers(sql, s.provider_id), { template: `service.${decision}`, title: decision === "approve" ? `“${s.name}” is approved` : `“${s.name}” needs changes`, body: note || "It's visible to customers while your profile and licence are in good standing.", link: "/provider/services" });
    await audit(sql, { actorId: admin.id, action: `service.${decision}`, targetType: "service", targetId: serviceId, reason: note });
  });
}

/** Replace the weekly hours. Each row: weekday (0 = Sunday) with start and end in HH:MM, Nairobi time. */
export async function saveAvailability(viewer: Viewer, providerId: string, data: FormData): Promise<void> {
  assertProviderMember(viewer, providerId);
  const rows: { weekday: number; start: string; end: string }[] = [];
  for (let d = 0; d < 7; d++) {
    if (data.get(`day${d}`) !== "on") continue;
    const start = String(data.get(`start${d}`) ?? "");
    const end = String(data.get(`end${d}`) ?? "");
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end) || end <= start) throw new UserError("Each open day needs a start time before its end time.", { [`end${d}`]: "After the start." });
    rows.push({ weekday: d, start, end });
  }
  const closed = String(data.get("closedDates") ?? "").split(/[\s,]+/).filter(Boolean);
  if (closed.some((c) => !/^\d{4}-\d{2}-\d{2}$/.test(c))) throw new UserError("Write closed dates as YYYY-MM-DD.", { closedDates: "e.g. 2026-12-25" });
  await asService(async (sql) => {
    await sql.query("delete from availability_rules where provider_id = $1", [providerId]);
    for (const r of rows) await sql.query("insert into availability_rules (provider_id, weekday, start_time, end_time) values ($1, $2, $3, $4)", [providerId, r.weekday, r.start, r.end]);
    await sql.query("delete from availability_exceptions where provider_id = $1 and on_date >= current_date", [providerId]);
    for (const c of closed) await sql.query("insert into availability_exceptions (provider_id, on_date) values ($1, $2) on conflict do nothing", [providerId, c]);
  });
}
