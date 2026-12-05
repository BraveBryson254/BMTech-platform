import "server-only";
import { redirect } from "next/navigation";
import { requireViewer } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, asUser, one } from "@/server/db";

export interface MyProvider {
  id: string; slug: string; display_name: string; kind: string; verification_status: string; status_reason: string | null; profession: string; profession_id: string; country: string;
  licence_required: boolean; regulator_name: string | null; listable: boolean; licensed: boolean; subscribed: boolean; is_owner: boolean;
}

export async function myProvider(viewer: Viewer): Promise<MyProvider | null> {
  if (!viewer.providerIds.length) return null;
  return asService((sql) =>
    one<MyProvider>(
      sql,
      `select p.id, p.slug, p.display_name, p.kind, p.verification_status, p.status_reason, pr.name profession, p.profession_id, p.country,
              coalesce(r.licence_required, false) licence_required, r.regulator_name, app.provider_listable(p.id) listable, app.provider_licensed(p.id) licensed, app.provider_subscribed(p.id) subscribed, p.owner_user_id = $2 is_owner
         from providers p join professions pr on pr.id = p.profession_id left join licence_rules r on r.profession_id = p.profession_id and r.country = p.country
        where p.id = $1`, [viewer.providerIds[0], viewer.id]));
}

export async function requireProviderPage(path: string) {
  const viewer = await requireViewer(path);
  const provider = await myProvider(viewer);
  if (!provider) redirect("/join/provider");
  return { viewer, provider };
}

export interface ServiceCard {
  id: string; slug: string; name: string; price_mode: string; price_minor: number | null; currency: string; duration_minutes: number; delivery_modes: string[]; city: string | null;
  category: string; provider_name: string; provider_slug: string; regulated: boolean;
}

const CARD_SQL = `
  select s.id, s.slug, s.name, s.price_mode, s.price_minor, s.currency, s.duration_minutes, s.delivery_modes, s.city, c.name category,
         p.display_name provider_name, p.slug provider_slug, s.regulated
    from services s join service_categories c on c.id = s.category_id join providers p on p.id = s.provider_id`;

/** Public service search. RLS limits it to approved services of listable (and, where needed, licensed) providers. */
export function searchServices(viewerId: string | null, params: { q?: string; category?: string; mode?: string; limit?: number }) {
  return asUser(viewerId, (sql) =>
    sql.query<ServiceCard>(
      `${CARD_SQL}
        where ($1::text is null or s.search @@ websearch_to_tsquery('simple', $1) or s.search @@ websearch_to_tsquery('english', $1) or s.name ilike '%' || $1 || '%' or p.display_name ilike '%' || $1 || '%')
          and ($2::text is null or c.slug = $2 or c.parent_id = (select id from service_categories where slug = $2))
          and ($3::text is null or $3 = any(s.delivery_modes))
        order by s.rating_count desc, s.created_at desc limit $4`,
      [params.q?.trim() || null, params.category || null, params.mode || null, params.limit ?? 48]));
}

export function serviceCategories() {
  return asUser(null, (sql) => sql.query<{ id: string; slug: string; name: string; group_kind: string; profession_id: string | null }>("select id, slug, name, group_kind, profession_id from service_categories where is_active order by sort, name"));
}

export function serviceBySlug(viewerId: string | null, slug: string) {
  return asUser(viewerId, async (sql) => {
    const s = await one<ServiceCard & { description: string; booking_requirements: string | null; cancellation_policy: string; provider_id: string }>(
      sql, `${CARD_SQL.replace("select s.id,", "select s.description, s.booking_requirements, s.cancellation_policy, s.provider_id, s.id,")} where s.slug = $1`, [slug]);
    return s;
  });
}

/** Public provider profile: only what's safe to show, plus the verified licence facts customers rely on. */
export async function providerProfile(viewerId: string | null, slug: string) {
  const p = await asUser(viewerId, (sql) =>
    one<{ id: string; slug: string; display_name: string; professional_title: string | null; kind: string; org_type: string | null; city: string; area: string | null; bio: string; verification_status: string; rating_avg: string | null; rating_count: number }>(
      sql, "select id, slug, display_name, professional_title, kind, org_type, city, area, bio, verification_status, rating_avg, rating_count from providers where slug = $1", [slug]));
  if (!p) return null;
  const [licence, qualifications, services, profession] = await Promise.all([
    asService((sql) => one<{ regulator_name: string; registration_number: string; expires_on: Date; verified_at: Date }>(
      sql, "select regulator_name, registration_number, expires_on, verified_at from licences where provider_id = $1 and status = 'verified' and expires_on >= current_date order by expires_on desc limit 1", [p.id])),
    asUser(viewerId, (sql) => sql.query<{ title: string; institution: string; year_awarded: number | null }>("select title, institution, year_awarded from qualifications where provider_id = $1 and verified order by year_awarded desc nulls last", [p.id])),
    asUser(viewerId, (sql) => sql.query<ServiceCard>(`${CARD_SQL} where s.provider_id = $1 order by s.name`, [p.id])),
    asService((sql) => one<{ name: string }>(sql, "select pr.name from providers p join professions pr on pr.id = p.profession_id where p.id = $1", [p.id])),
  ]);
  return { provider: p, licence, qualifications, services, profession: profession?.name ?? "" };
}

export function providerDirectory(viewerId: string | null, q?: string) {
  return asUser(viewerId, (sql) =>
    sql.query<{ id: string; slug: string; display_name: string; professional_title: string | null; city: string; services: number }>(
      `select p.id, p.slug, p.display_name, p.professional_title, p.city, (select count(*)::int from services s where s.provider_id = p.id) services
         from providers p where ($1::text is null or p.display_name ilike '%' || $1 || '%' or p.city ilike '%' || $1 || '%') order by p.display_name limit 100`, [q?.trim() || null]));
}

export interface BookingRow { id: string; number: string; status: string; payment_status: string; starts: Date; ends: Date; price_minor: number; currency: string; service: string; service_slug: string; provider_name: string; customer_name: string; delivery_mode: string; notes: string | null; hold_expires_at: Date | null; cancelled_reason: string | null; refund_status: string | null }

const BOOKING_SQL = `
  select b.id, b.number, b.status, b.payment_status, lower(b.slot) starts, upper(b.slot) ends, b.price_minor, b.currency, s.name service, s.slug service_slug,
         p.display_name provider_name, u.full_name customer_name, b.delivery_mode, b.notes, b.hold_expires_at, b.cancelled_reason,
         (select r.status from commerce.refunds r where r.booking_id = b.id order by r.created_at desc limit 1) refund_status
    from commerce.bookings b join services s on s.id = b.service_id join providers p on p.id = b.provider_id join users u on u.id = b.customer_id`;

export const customerBookings = (viewer: Viewer) =>
  asService((sql) => sql.query<BookingRow>(`${BOOKING_SQL} where b.customer_id = $1 and b.status <> 'expired' order by lower(b.slot) desc limit 100`, [viewer.id]));
export const customerBooking = (viewer: Viewer, id: string) =>
  asService((sql) => one<BookingRow>(sql, `${BOOKING_SQL} where b.id = $1 and b.customer_id = $2`, [id, viewer.id]));
export const providerBookings = (providerId: string) =>
  asService((sql) => sql.query<BookingRow>(`${BOOKING_SQL} where b.provider_id = $1 and b.status not in ('held', 'expired') order by lower(b.slot) desc limit 200`, [providerId]));
/** A provider sees the customer's phone only once the booking is paid. */
export const providerBooking = (providerId: string, id: string) =>
  asService((sql) => one<BookingRow & { customer_phone: string | null; customer_email: string }>(
    sql, `${BOOKING_SQL.replace("select b.id,", "select case when b.payment_status = 'paid' then u.phone end customer_phone, case when b.payment_status = 'paid' then u.email::text end customer_email, b.id,")} where b.id = $1 and b.provider_id = $2 and b.status not in ('held', 'expired')`, [id, providerId]));
export const bookingEvents = (id: string) =>
  asService((sql) => sql.query<{ from_status: string | null; to_status: string; note: string | null; created_at: Date; vendor_order_id: null }>("select from_status, to_status, note, created_at, null vendor_order_id from commerce.booking_events where booking_id = $1 order by id", [id]));
