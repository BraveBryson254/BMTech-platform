import "server-only";
import { createSubscription } from "@/server/subscriptions";
import { z } from "zod";
import { audit } from "@/server/audit";
import { assertProviderMember, requirePermission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, one, type Sql } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import { UserError } from "@/server/errors";
import { adminsWith, notify, providerMembers } from "@/server/notifications/notify";
import { storePrivateDocument } from "@/server/storage";
import { countryCode, email, optionalText, parseForm, phone, text } from "@/server/validation";
import { slugify } from "@/lib/format";
import { rateLimit } from "@/server/rate-limit";

const date = (label: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label}: use the date picker.`);

const applicationSchema = z.object({
  kind: z.enum(["individual", "organisation"], { message: "Choose individual or organisation." }),
  orgType: z.enum(["", "clinic", "hospital", "rehabilitation_centre", "practice", "company", "other"]).optional(),
  displayName: text(2, 120, "Display name"),
  legalName: text(2, 160, "Legal name"),
  professionalTitle: optionalText(120),
  professionId: z.string().uuid("Choose your profession."),
  email, phone,
  country: countryCode,
  city: text(2, 80, "City"),
  area: optionalText(80),
  bio: text(40, 3000, "About you"),
  registrationNumber: optionalText(80),
  qualificationTitle: optionalText(160),
  qualificationInstitution: optionalText(160),
  qualificationYear: optionalText(4),
});

const licenceSchema = z.object({
  regulatorName: text(3, 160, "Regulator"),
  licenceNumber: text(2, 80, "Registration number"),
  practisingNumber: optionalText(60),
  specialty: optionalText(120),
  issuedOn: date("Issued on"),
  expiresOn: date("Expires on"),
});

export interface LicenceRule { licence_required: boolean; regulator_name: string | null; needs_review: boolean; renewal_months: number | null }

export const licenceRule = (sql: Sql, professionId: string, country: string) =>
  one<LicenceRule>(sql, "select licence_required, regulator_name, needs_review, renewal_months from licence_rules where profession_id = $1 and country = $2", [professionId, country]);

const file = (data: FormData, key: string) => {
  const f = data.get(key);
  return f instanceof File && f.size > 0 ? f : null;
};

async function addLicence(sql: Sql, providerId: string, professionId: string, country: string, data: FormData, ownerId: string) {
  const l = parseForm(licenceSchema, data);
  if (l.expiresOn <= l.issuedOn) throw new UserError("The expiry date must be after the issue date.", { expiresOn: "After the issue date." });
  if (new Date(l.expiresOn) < new Date(new Date().toDateString())) throw new UserError("This licence has already expired. Upload your current licence.", { expiresOn: "Already expired." });
  const doc = file(data, "licenceDocument");
  if (!doc) throw new UserError("Upload a copy of your licence or practising certificate.", { licenceDocument: "Required." });
  const fileId = await storePrivateDocument(sql, doc, { ownerId, purpose: "professional_licence" });
  const row = (await one<{ id: string }>(
    sql,
    `insert into licences (provider_id, profession_id, country, regulator_name, registration_number, licence_number, specialty, issued_on, expires_on, document_file_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [providerId, professionId, country, l.regulatorName, l.licenceNumber, l.practisingNumber ?? null, l.specialty ?? null, l.issuedOn, l.expiresOn, fileId],
  ))!;
  await sql.query("insert into verification_records (subject_type, subject_id, to_status, reason) values ('licence', $1, 'submitted', 'Uploaded by provider; not yet checked')", [row.id]);
  return row.id;
}

/** Apply as a professional. Nothing uploaded counts as verified until an admin checks it against the regulator. */
export async function submitProviderApplication(viewer: Viewer, data: FormData): Promise<string> {
  await rateLimit(`provider-apply:${viewer.id}`, 5, 86400);
  const input = parseForm(applicationSchema, data);
  if (input.kind === "organisation" && !input.orgType) throw new UserError("Choose the type of organisation.", { orgType: "Required." });
  return asService(async (sql) => {
    if (await one(sql, "select 1 from providers where owner_user_id = $1", [viewer.id])) throw new UserError("You already have a provider profile.");
    const profession = await one<{ id: string }>(sql, "select id from professions where id = $1", [input.professionId]);
    if (!profession) throw new UserError("Choose your profession.", { professionId: "Required." });
    const rule = await licenceRule(sql, input.professionId, input.country);
    let slug = slugify(input.displayName) || "provider";
    while (await one(sql, "select 1 from providers where slug = $1", [slug])) slug = `${slugify(input.displayName)}-${Math.random().toString(36).slice(2, 6)}`;
    let providerId: string;
    try {
      providerId = (await one<{ id: string }>(
        sql,
        `insert into providers (kind, org_type, owner_user_id, slug, display_name, legal_name, professional_title, profession_id, email, phone, country, city, area, bio, registration_number, verification_status)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'pending_verification') returning id`,
        [input.kind, input.kind === "organisation" ? input.orgType : null, viewer.id, slug, input.displayName, input.legalName, input.professionalTitle ?? null,
          input.professionId, input.email, input.phone, input.country, input.city, input.area ?? null, input.bio, input.registrationNumber ?? null],
      ))!.id;
    } catch (err) {
      if (pgCode(err) === PG.uniqueViolation) throw new UserError("You already have a provider profile.");
      throw err;
    }
    await sql.query("insert into provider_members (provider_id, user_id, role) values ($1, $2, 'owner')", [providerId, viewer.id]);
    await createSubscription(sql, { kind: "provider", id: providerId });
    if (rule?.licence_required || file(data, "licenceDocument")) await addLicence(sql, providerId, input.professionId, input.country, data, viewer.id);
    if (input.qualificationTitle && input.qualificationInstitution) {
      const doc = file(data, "qualificationDocument");
      const docId = doc ? await storePrivateDocument(sql, doc, { ownerId: viewer.id, purpose: "qualification" }) : null;
      const year = input.qualificationYear ? Number(input.qualificationYear) : null;
      await sql.query("insert into qualifications (provider_id, title, institution, year_awarded, document_file_id) values ($1, $2, $3, $4, $5)",
        [providerId, input.qualificationTitle, input.qualificationInstitution, year && year >= 1950 && year <= 2100 ? year : null, docId]);
    }
    await sql.query("insert into verification_records (subject_type, subject_id, to_status) values ('provider', $1, 'pending_verification')", [providerId]);
    await notify(sql, await adminsWith(sql, "providers.verify"), { template: "provider.applied", title: `Provider to verify: ${input.displayName}`, body: rule?.licence_required ? `Licence required (${rule.regulator_name}).` : "No licence required for this profession.", link: `/admin/providers/${providerId}` });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "provider.applied", targetType: "provider", targetId: providerId });
    return providerId;
  });
}

/** A provider uploads a renewed licence; it replaces the current one once verified. */
export async function submitRenewal(viewer: Viewer, providerId: string, data: FormData): Promise<void> {
  assertProviderMember(viewer, providerId);
  await asService(async (sql) => {
    const p = await one<{ profession_id: string; country: string; verification_status: string }>(sql, "select profession_id, country, verification_status from providers where id = $1 for update", [providerId]);
    if (!p || ["rejected", "suspended"].includes(p.verification_status)) throw new UserError("Your profile can't take licence updates right now. Contact BMTech.");
    if (await one(sql, "select 1 from licences where provider_id = $1 and status in ('submitted', 'under_review')", [providerId])) throw new UserError("A licence is already waiting for review.");
    await addLicence(sql, providerId, p.profession_id, p.country, data, viewer.id);
    if (p.verification_status === "licence_expired") await setStatus(sql, providerId, "licence_expired", "renewal_pending", null, "Renewed licence uploaded");
    await notify(sql, await adminsWith(sql, "providers.verify"), { template: "licence.renewal", title: "Licence renewal to verify", body: "A provider uploaded a renewed licence.", link: `/admin/providers/${providerId}` });
  });
}

async function setStatus(sql: Sql, providerId: string, from: string, to: string, adminId: string | null, reason: string | null) {
  await sql.query("update providers set verification_status = $2, status_reason = $3 where id = $1", [providerId, to, reason]);
  await sql.query("insert into verification_records (subject_type, subject_id, from_status, to_status, reason, admin_id) values ('provider', $1, $2, $3, $4, $5)", [providerId, from, to, reason, adminId]);
}

const evidenceSchema = z.object({
  source: text(3, 200, "Where you checked"),
  evidence: text(10, 2000, "What you found"),
});

/**
 * Verify or reject a licence. Verification needs a named source (e.g. the regulator's online register),
 * a written note of what was found, and a confirmed licence rule. The uploaded copy alone is never enough.
 */
export async function decideLicence(licenceId: string, decision: "verify" | "reject", data: FormData): Promise<void> {
  const admin = await requirePermission("providers.verify");
  await asService(async (sql) => {
    const l = await one<{ provider_id: string; status: string; expires_on: string; profession_id: string; country: string; display_name: string }>(
      sql, "select l.provider_id, l.status, l.expires_on::text, l.profession_id, l.country, p.display_name from licences l join providers p on p.id = l.provider_id where l.id = $1 for update of l", [licenceId]);
    if (!l) throw new UserError("Licence not found.");
    if (!["submitted", "under_review"].includes(l.status)) throw new UserError("This licence has already been decided.");
    if (decision === "reject") {
      const reason = String(data.get("reason") ?? "").trim();
      if (reason.length < 5) throw new UserError("Give a reason; the provider will see it.", { reason: "Required." });
      await sql.query("update licences set status = 'rejected', evidence_note = $2 where id = $1", [licenceId, reason]);
      await sql.query("insert into verification_records (subject_type, subject_id, from_status, to_status, reason, admin_id) values ('licence', $1, $2, 'rejected', $3, $4)", [licenceId, l.status, reason, admin.id]);
      await notify(sql, await providerMembers(sql, l.provider_id), { template: "licence.rejected", title: "Licence not verified", body: reason, link: "/provider" });
      return;
    }
    const ev = parseForm(evidenceSchema, data);
    const rule = await licenceRule(sql, l.profession_id, l.country);
    if (rule?.needs_review) throw new UserError("Confirm the licence rule for this profession first (Provider verification → Licence rules).");
    if (new Date(l.expires_on) < new Date(new Date().toDateString())) throw new UserError("This licence has expired; it can't be verified.");
    const evidenceFile = data.get("evidenceFile");
    const evidenceId = evidenceFile instanceof File && evidenceFile.size > 0 ? await storePrivateDocument(sql, evidenceFile, { ownerId: admin.id, purpose: "verification_evidence" }) : null;
    await sql.query("update licences set status = 'superseded' where provider_id = $1 and status = 'verified' and id <> $2", [l.provider_id, licenceId]);
    await sql.query(
      "update licences set status = 'verified', verified_at = now(), verified_by = $2, verification_source = $3, evidence_note = $4, evidence_file_id = $5 where id = $1",
      [licenceId, admin.id, ev.source, ev.evidence, evidenceId]);
    await sql.query("insert into verification_records (subject_type, subject_id, from_status, to_status, source, evidence, admin_id) values ('licence', $1, $2, 'verified', $3, $4, $5)",
      [licenceId, l.status, ev.source, ev.evidence, admin.id]);
    // A renewal brings a lapsed provider straight back.
    const p = await one<{ verification_status: string }>(sql, "select verification_status from providers where id = $1", [l.provider_id]);
    if (p && ["licence_expired", "renewal_pending"].includes(p.verification_status)) await setStatus(sql, l.provider_id, p.verification_status, "verified", admin.id, "Renewed licence verified");
    await notify(sql, await providerMembers(sql, l.provider_id), { template: "licence.verified", title: "Licence verified", body: `Valid until ${l.expires_on}.`, link: "/provider" });
    await audit(sql, { actorId: admin.id, action: "licence.verified", targetType: "licence", targetId: licenceId, after: { source: ev.source } });
  });
}

export type ProviderDecision = "verify" | "reject" | "suspend" | "reinstate";
const FROM: Record<ProviderDecision, string[]> = {
  verify: ["pending_verification", "under_review", "unverified"],
  reject: ["pending_verification", "under_review", "unverified"],
  suspend: ["verified", "renewal_pending", "licence_expired"],
  reinstate: ["suspended", "rejected"],
};

/** Approve or refuse a provider profile. A profession that needs a licence can't be verified without a current verified one. */
export async function decideProvider(providerId: string, decision: ProviderDecision, reason: string | null): Promise<void> {
  const admin = await requirePermission("providers.verify");
  if ((decision === "reject" || decision === "suspend") && !reason?.trim()) throw new UserError("Give a reason; the provider will see it.", { reason: "Required." });
  await asService(async (sql) => {
    const p = await one<{ verification_status: string; profession_id: string; country: string }>(sql, "select verification_status, profession_id, country from providers where id = $1 for update", [providerId]);
    if (!p) throw new UserError("Provider not found.");
    if (!FROM[decision].includes(p.verification_status)) throw new UserError(`A provider that is ${p.verification_status.replace(/_/g, " ")} can't be moved that way.`);
    if (decision === "verify" || decision === "reinstate") {
      const rule = await licenceRule(sql, p.profession_id, p.country);
      if (rule?.needs_review) throw new UserError("Confirm the licence rule for this profession first.");
      if (rule?.licence_required) {
        const ok = await one(sql, "select 1 from licences where provider_id = $1 and profession_id = $2 and status = 'verified' and expires_on >= current_date", [providerId, p.profession_id]);
        if (!ok) throw new UserError("Verify a current licence first. This profession needs one.");
      }
    }
    const to = { verify: "verified", reject: "rejected", suspend: "suspended", reinstate: "verified" }[decision];
    await setStatus(sql, providerId, p.verification_status, to, admin.id, reason?.trim() || null);
    await notify(sql, await providerMembers(sql, providerId), {
      template: `provider.${decision}`, title: { verify: "Your profile is verified", reject: "Your profile wasn't approved", suspend: "Your profile is suspended", reinstate: "Your profile is active again" }[decision],
      body: reason?.trim() || "You can now publish services and take bookings.", link: "/provider",
    });
    await audit(sql, { actorId: admin.id, action: `provider.${decision}`, targetType: "provider", targetId: providerId, reason });
  });
}

/** Confirm or correct a licence rule (the seeded ones are research and need checking against the regulator). */
export async function confirmLicenceRule(professionId: string, country: string, data: FormData): Promise<void> {
  const admin = await requirePermission("providers.verify");
  const required = data.get("licenceRequired") === "on";
  const regulator = String(data.get("regulatorName") ?? "").trim();
  const months = Number(data.get("renewalMonths") ?? 0) || null;
  if (required && regulator.length < 3) throw new UserError("Name the regulator.", { regulatorName: "Required when a licence is needed." });
  await asService(async (sql) => {
    const before = await licenceRule(sql, professionId, country);
    await sql.query(
      `insert into licence_rules (profession_id, country, licence_required, regulator_name, renewal_months, needs_review, updated_by, updated_at)
       values ($1, $2, $3, $4, $5, false, $6, now())
       on conflict (profession_id, country) do update set licence_required = excluded.licence_required, regulator_name = excluded.regulator_name,
         renewal_months = excluded.renewal_months, needs_review = false, updated_by = excluded.updated_by, updated_at = now()`,
      [professionId, country, required, required ? regulator : null, months, admin.id]);
    await audit(sql, { actorId: admin.id, action: "licence_rule.confirmed", targetType: "profession", targetId: professionId, before, after: { required, regulator, months } });
  });
}

/** Daily: expire lapsed licences, take affected providers off the market, and remind those expiring soon. */
export async function runLicenceExpiry(): Promise<{ expired: number; reminded: number }> {
  return asService(async (sql) => {
    const lapsed = await sql.query<{ id: string; provider_id: string }>("update licences set status = 'expired' where status = 'verified' and expires_on < current_date returning id, provider_id");
    for (const l of lapsed) await sql.query("insert into verification_records (subject_type, subject_id, from_status, to_status, reason) values ('licence', $1, 'verified', 'expired', 'Expiry date passed')", [l.id]);
    // Providers in a licensed profession who no longer hold a current verified licence.
    const affected = await sql.query<{ id: string; verification_status: string }>(
      `select p.id, p.verification_status from providers p join licence_rules r on r.profession_id = p.profession_id and r.country = p.country and r.licence_required
        where p.verification_status in ('verified', 'renewal_pending')
          and not exists (select 1 from licences l where l.provider_id = p.id and l.profession_id = p.profession_id and l.status = 'verified' and l.expires_on >= current_date)`);
    for (const p of affected) {
      const pendingRenewal = await one(sql, "select 1 from licences where provider_id = $1 and status in ('submitted', 'under_review')", [p.id]);
      const to = pendingRenewal ? "renewal_pending" : "licence_expired";
      // renewal_pending stays listable for non-regulated services only; regulated ones are hidden by app.provider_licensed.
      if (to !== p.verification_status) await setStatus(sql, p.id, p.verification_status, to, null, "Licence expired");
      await notify(sql, await providerMembers(sql, p.id), { template: "licence.expired", title: "Your licence has expired", body: "Regulated services are hidden until a renewed licence is verified. Upload it from your dashboard.", link: "/provider" });
    }
    const soon = await sql.query<{ provider_id: string; expires_on: string }>(
      "select provider_id, expires_on::text from licences where status = 'verified' and expires_on in (current_date + 30, current_date + 7)");
    for (const s of soon) await notify(sql, await providerMembers(sql, s.provider_id), { template: "licence.expiring", title: "Licence expiring soon", body: `Your licence expires on ${s.expires_on}. Upload the renewal to stay listed.`, link: "/provider" });
    return { expired: lapsed.length, reminded: soon.length };
  });
}

/**
 * Revoke a verified licence (e.g. the regulator struck the provider off, or the evidence was false).
 * The provider is suspended at once, so regulated and unregulated listings stop. Needs a written reason.
 */
export async function revokeLicence(licenceId: string, reason: string): Promise<void> {
  const admin = await requirePermission("providers.verify");
  if (reason.trim().length < 10) throw new UserError("Record why the licence is revoked.", { reason: "At least 10 characters." });
  await asService(async (sql) => {
    const l = await one<{ provider_id: string; status: string }>(sql, "select provider_id, status from licences where id = $1 and status in ('verified', 'under_review', 'submitted') for update", [licenceId]);
    if (!l) throw new UserError("Only current licences can be revoked.");
    await sql.query("update licences set status = 'revoked' where id = $1", [licenceId]);
    await sql.query("insert into verification_records (subject_type, subject_id, from_status, to_status, reason, admin_id) values ('licence', $1, $2, 'revoked', $3, $4)", [licenceId, l.status, reason.trim(), admin.id]);
    const p = (await one<{ verification_status: string }>(sql, "select verification_status from providers where id = $1 for update", [l.provider_id]))!;
    if (p.verification_status !== "suspended") await setStatus(sql, l.provider_id, p.verification_status, "suspended", admin.id, `Licence revoked: ${reason.trim()}`);
    await notify(sql, await providerMembers(sql, l.provider_id), { template: "licence.revoked", title: "Your licence was revoked on BMTech", body: `${reason.trim()} Your listings are paused. Contact BMTech if you believe this is wrong.`, link: "/provider" });
    await audit(sql, { actorId: admin.id, action: "licence.revoked", targetType: "licence", targetId: licenceId, reason });
  });
}
