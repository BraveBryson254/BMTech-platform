import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { parseMajor } from "@/lib/format";
import { getSetting, type SettingKey } from "@/server/settings";
import { optionalText, parseForm } from "@/server/validation";

/** Numeric settings an admin may change, with their allowed range. */
export const NUMERIC_SETTINGS: { key: SettingKey; label: string; min: number; max: number; unit: string }[] = [
  { key: "subscriptions.grace_days", label: "Grace period after a missed renewal", min: 0, max: 30, unit: "days" },
  { key: "subscriptions.reminder_days", label: "Renewal reminder", min: 1, max: 14, unit: "days before" },
  { key: "orders.payment_window_minutes", label: "Time to pay for an order", min: 15, max: 1440, unit: "minutes" },
  { key: "bookings.hold_minutes", label: "Booking slot hold", min: 5, max: 60, unit: "minutes" },
  { key: "payouts.hold_days_after_delivery", label: "Vendor payout hold after delivery", min: 0, max: 60, unit: "days" },
  { key: "payouts.hold_days_after_service", label: "Provider payout hold after service", min: 0, max: 60, unit: "days" },
  { key: "quotes.document_retention_days", label: "Keep quotation health documents for", min: 30, max: 3650, unit: "days" },
  { key: "subscriptions.renew_window_days", label: "Renewal can be paid", min: 1, max: 28, unit: "days before the period ends" },
  { key: "fx.margin_bps", label: "Exchange-rate margin", min: 0, max: 1000, unit: "basis points added to converted charges" },
  { key: "fx.max_age_hours", label: "Automatic rate goes stale after", min: 1, max: 168, unit: "hours" },
  { key: "notifications.max_per_hour", label: "Most messages per person per channel", min: 1, max: 200, unit: "per hour" },
  { key: "reviews.window_days", label: "Customers can review for", min: 7, max: 365, unit: "days after the booking or delivery" },
  { key: "bookings.reschedule_min_hours", label: "Reschedules close before the appointment", min: 1, max: 168, unit: "hours" },
  { key: "bookings.reschedule_max", label: "Most reschedules per booking", min: 0, max: 10, unit: "changes" },
  { key: "bookings.reschedule_response_hours", label: "Time to answer a reschedule", min: 1, max: 168, unit: "hours" },
  { key: "payouts.weekday", label: "Weekly settlement day", min: 0, max: 6, unit: "0 Sunday, 1 Monday … 6 Saturday" },
  { key: "payouts.min_minor", label: "Smallest payout", min: 0, max: 10_000_000, unit: "in cents (100000 = KES 1,000)" },
];

const YES_NO = (yes: string, no: string) => [{ value: "true", label: yes }, { value: "false", label: no }];

/** Settings with a fixed set of values. */
export const CHOICE_SETTINGS: { key: SettingKey; label: string; options: { value: string; label: string }[] }[] = [
  { key: "subscriptions.providers_required", label: "Providers need a subscription to be listed", options: [{ value: "true", label: "Yes (approved model)" }, { value: "false", label: "No, list without one" }] },
  { key: "fx.provider", label: "Automatic exchange rates", options: [
    { value: "manual", label: "Off: manual rates only" },
    { value: "exchangerate_api", label: "ExchangeRate-API (needs EXCHANGERATE_API_KEY)" },
    { value: "open_er_api", label: "ExchangeRate-API open access (daily, no key)" }] },
  { key: "fx.fallback", label: "When no fresh rate exists", options: [{ value: "last_known", label: "Use the last known rate" }, { value: "block", label: "Stop converting until a rate is set" }] },
  { key: "reviews.moderation", label: "Review moderation", options: [{ value: "post", label: "Publish at once; moderate on report" }, { value: "pre", label: "Hold each review until a moderator publishes it" }] },
  { key: "reviews.show_on_profiles", label: "Show reviews on provider profiles", options: YES_NO("Yes", "No") },
  { key: "payouts.frequency", label: "Settlement schedule", options: [{ value: "weekly", label: "Weekly (approved model)" }, { value: "daily", label: "Daily" }] },
  { key: "payments.split_enabled", label: "Paystack split payments for standard goods", options: YES_NO("On (needs vendor subaccounts)", "Off") },
  { key: "payments.controlled_settlement_approved", label: "BMTech may collect and settle later with live keys", options: YES_NO("Approved by Paystack and legal advisers", "Not yet approved") },
  { key: "payouts.live_enabled", label: "Send real payout transfers", options: YES_NO("Yes, transfers are approved", "No, record manual payments") },
];

/** Switches that carry legal or money-movement risk: only a Super Admin changes them. */
export const SUPER_ADMIN_ONLY = new Set<SettingKey>(["payments.split_enabled", "payments.controlled_settlement_approved", "payouts.live_enabled"]);

export async function updateSettings(data: FormData): Promise<number> {
  const admin = await requirePermission("settings.manage");
  return asService(async (sql) => {
    let changed = 0;
    for (const s of NUMERIC_SETTINGS) {
      const raw = data.get(s.key);
      if (raw === null) continue;
      const v = Number(String(raw).trim());
      if (!Number.isInteger(v) || v < s.min || v > s.max) throw new UserError("Please check the highlighted fields.", { [s.key]: `Whole number from ${s.min} to ${s.max}.` });
      const before = await getSetting(sql, s.key);
      if (before === v) continue;
      await sql.query("update settings set value = $2::jsonb, updated_by = $3, updated_at = now() where key = $1", [s.key, JSON.stringify(v), admin.id]);
      await audit(sql, { actorId: admin.id, action: "setting.update", targetType: "setting", targetId: null, before: { [s.key]: before }, after: { [s.key]: v } });
      changed++;
    }
    for (const c of CHOICE_SETTINGS) {
      const raw = data.get(c.key);
      if (raw === null) continue;
      if (!c.options.some((o) => o.value === raw)) throw new UserError("Please check the highlighted fields.", { [c.key]: "Choose one of the options." });
      const v = raw === "true" ? true : raw === "false" ? false : String(raw);
      const before = await getSetting(sql, c.key);
      if (before === v) continue;
      if (SUPER_ADMIN_ONLY.has(c.key) && !(await one(sql, "select 1 from admin_roles where user_id = $1 and role_code = 'super_admin'", [admin.id]))) {
        throw new UserError("Only a Super Admin can change payment routing and live transfers.", { [c.key]: "Super Admin only." });
      }
      await sql.query("update settings set value = $2::jsonb, updated_by = $3, updated_at = now() where key = $1", [c.key, JSON.stringify(v), admin.id]);
      await audit(sql, { actorId: admin.id, action: "setting.update", targetType: "setting", targetId: null, before: { [c.key]: before }, after: { [c.key]: v } });
      changed++;
    }
    if (data.has("channels")) {
      const before = await getSetting(sql, "notifications.channels");
      const after = { email: data.get("email") === "on", sms: data.get("sms") === "on", whatsapp: data.get("whatsapp") === "on" };
      if ((Object.keys(after) as (keyof typeof after)[]).some((k) => !!before[k] !== after[k])) {
        await sql.query("update settings set value = $2::jsonb, updated_by = $3, updated_at = now() where key = $1", ["notifications.channels", JSON.stringify(after), admin.id]);
        await audit(sql, { actorId: admin.id, action: "setting.update", targetType: "setting", before: { "notifications.channels": before }, after: { "notifications.channels": after } });
        changed++;
      }
    }
    return changed;
  });
}

/** Change a launch plan's reference price (vendor or provider). Paid periods are untouched; the next charge uses the new price. */
export async function savePlan(data: FormData): Promise<void> {
  const admin = await requirePermission("settings.manage");
  const priceMinor = parseMajor(data.get("price"));
  if (priceMinor == null || priceMinor <= 0 || priceMinor > 100_000) throw new UserError("Please check the highlighted fields.", { price: "Enter a price between 0.01 and 1,000." });
  const active = data.get("active") === "on";
  await asService(async (sql) => {
    const code = data.get("plan") === "provider-monthly" ? "provider-monthly" : "vendor-monthly";
    const before = await one<{ id: string; price_minor: number; is_active: boolean }>(sql, "select id, price_minor, is_active from commerce.subscription_plans where code = $1 for update", [code]);
    if (!before) throw new UserError("That plan is missing; run the migrations.");
    await sql.query("update commerce.subscription_plans set price_minor = $2, is_active = $3, updated_by = $4, updated_at = now() where id = $1", [before.id, priceMinor, active, admin.id]);
    await audit(sql, { actorId: admin.id, action: "plan.update", targetType: "subscription_plan", targetId: before.id, before, after: { price_minor: priceMinor, is_active: active } });
  });
}

const optId = z.string().uuid().optional().or(z.literal("").transform(() => undefined));
const proposalSchema = z.object({
  scope: z.enum(["default", "category", "vendor", "service_category", "provider", "quotation"]),
  categoryId: optId,
  vendorId: optId,
  serviceCategoryId: optId,
  providerId: optId,
  rate: z.coerce.number().min(0, "0 or more.").max(50, "At most 50%."),
  effectiveFrom: z.string().optional().transform((v, ctx) => {
    if (!v) return null;
    const d = new Date(`${v}T00:00:00+03:00`); // dates are Nairobi days
    if (Number.isNaN(d.getTime())) { ctx.addIssue({ code: "custom", message: "Enter a valid date." }); return z.NEVER; }
    return d;
  }),
  note: optionalText(500),
});

const TARGET = { category: "categoryId", vendor: "vendorId", service_category: "serviceCategoryId", provider: "providerId" } as const;

/** Propose a commission rule. It stays inactive until a Super Admin activates it. */
export async function proposeCommission(data: FormData): Promise<string> {
  const admin = await requirePermission("finance.manage");
  const p = parseForm(proposalSchema, data);
  const field = TARGET[p.scope as keyof typeof TARGET];
  if (field && !p[field]) throw new UserError("Please check the highlighted fields.", { [field]: "Choose who this applies to." });
  const bps = Math.round(p.rate * 100);
  const t = (k: keyof typeof TARGET) => (p.scope === k ? p[TARGET[k]] : null);
  return asService(async (sql) => {
    const r = (await one<{ id: string }>(sql,
      `insert into commerce.commission_rules (scope, category_id, vendor_id, service_category_id, provider_id, rate_bps, created_by, note, effective_from)
       values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9, now())) returning id`,
      [p.scope, t("category"), t("vendor"), t("service_category"), t("provider"), bps, admin.id, p.note, p.effectiveFrom]))!;
    await audit(sql, { actorId: admin.id, action: "commission.propose", targetType: "commission_rule", targetId: r.id, after: { scope: p.scope, rate_bps: bps, effective_from: p.effectiveFrom } });
    return r.id;
  });
}

/**
 * Activate or retire a rule. Only a Super Admin activates commission (approved model); proposals come from finance,
 * so switching commission on takes both roles. The rule it replaces for the same target
 * stays in force until the new one's effective date, so there is never a gap or an overlap. History is never edited.
 */
export async function decideCommission(ruleId: string, decision: "approve" | "deactivate"): Promise<void> {
  const admin = await requirePermission("settings.manage");
  await asService(async (sql) => {
    const r = await one<{ id: string; scope: string; category_id: string | null; vendor_id: string | null; service_category_id: string | null; provider_id: string | null;
      is_active: boolean; created_by: string | null; deactivated_at: Date | null; rate_bps: number; effective_from: Date }>(
      sql, "select * from commerce.commission_rules where id = $1 for update", [ruleId]);
    if (!r) throw new UserError("Rule not found.");
    if (decision === "deactivate") {
      if (!r.is_active) throw new UserError("This rule isn't active.");
      await sql.query("update commerce.commission_rules set is_active = false, deactivated_at = now(), effective_to = least(coalesce(effective_to, now()), now()) where id = $1", [ruleId]);
    } else {
      if (r.is_active || r.deactivated_at) throw new UserError("Only a new proposal can be approved.");
      if (!(await one(sql, "select 1 from admin_roles where user_id = $1 and role_code = 'super_admin'", [admin.id]))) {
        throw new UserError("Only a Super Admin can switch commission on.");
      }
      const from = r.effective_from > new Date() ? r.effective_from : new Date();
      const same = `scope = $1 and category_id is not distinct from $2 and vendor_id is not distinct from $3
                    and service_category_id is not distinct from $4 and provider_id is not distinct from $5 and id <> $6`;
      const args = [r.scope, r.category_id, r.vendor_id, r.service_category_id, r.provider_id, ruleId];
      if (from.getTime() - Date.now() < 1000) {
        await sql.query(`update commerce.commission_rules set is_active = false, deactivated_at = now(), effective_to = now() where is_active and ${same}`, args);
      } else {
        await sql.query(`update commerce.commission_rules set effective_to = $7 where is_active and ${same} and (effective_to is null or effective_to > $7)`, [...args, from]);
      }
      await sql.query("update commerce.commission_rules set is_active = true, approved_by = $2, approved_at = now(), effective_from = $3 where id = $1", [ruleId, admin.id, from]);
    }
    await audit(sql, { actorId: admin.id, action: `commission.${decision}`, targetType: "commission_rule", targetId: ruleId, after: { rate_bps: r.rate_bps, scope: r.scope } });
  });
}
