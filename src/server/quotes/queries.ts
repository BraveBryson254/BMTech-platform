import "server-only";
import type { Viewer } from "@/server/auth/session";
import { asService, asUser, one } from "@/server/db";

export interface QuoteRow { id: string; version: number; amount_minor: number; delivery_minor: number; currency: string; valid_until: Date; lead_time_days: number; notes: string; status: string; created_at: Date }
export interface Message { id: number; body: string; created_at: Date; mine: boolean; from_vendor: boolean }
export interface DocRow { id: string; file_id: string; label: string; delete_after: Date }

const ACTIVE = ["submitted", "quoted", "clarification_requested", "accepted"];

/** Stores that can receive requests right now (entitled vendors only). */
export function vendorChoices(viewerId: string | null) {
  return asUser(viewerId, (sql) =>
    sql.query<{ vendor_id: string; name: string; slug: string }>("select s.vendor_id, s.name, s.slug from stores s where app.vendor_can_sell(s.vendor_id) order by s.name limit 200"));
}

export function myQuoteGroups(viewer: Viewer) {
  return asUser(viewer.id, (sql) =>
    sql.query<{ id: string; number: string; title: string; status: string; created_at: Date; vendors: number; quotes: number }>(
      `select g.id, g.number, g.title, g.status, g.created_at, (select count(*)::int from commerce.quote_requests r where r.group_id = g.id) vendors,
              (select count(*)::int from commerce.quotes q join commerce.quote_requests r on r.id = q.request_id where r.group_id = g.id and q.status in ('active', 'accepted')) quotes
         from commerce.quote_groups g where g.customer_id = $1 order by g.created_at desc limit 100`, [viewer.id]));
}

async function thread(sql: Parameters<Parameters<typeof asService>[0]>[0], requestId: string, viewer: Viewer, vendorId: string) {
  return sql.query<Message>(
    `select m.id, m.body, m.created_at, m.author_id = $2 mine, exists (select 1 from vendor_members vm where vm.vendor_id = $3 and vm.user_id = m.author_id) from_vendor
       from commerce.quote_messages m where m.request_id = $1 order by m.id`, [requestId, viewer.id, vendorId]);
}

/** The customer's view: every vendor's thread and quotes side by side. */
export async function customerQuoteGroup(viewer: Viewer, groupId: string) {
  return asService(async (sql) => {
    const group = await one<{ id: string; number: string; title: string; requirements: string; status: string; preferred_contact: string; created_at: Date; product_name: string | null; category_name: string | null }>(
      sql,
      `select g.id, g.number, g.title, g.requirements, g.status, g.preferred_contact, g.created_at, p.name product_name, c.name category_name
         from commerce.quote_groups g left join products p on p.id = g.product_id left join categories c on c.id = g.category_id
        where g.id = $1 and g.customer_id = $2`, [groupId, viewer.id]);
    if (!group) return null;
    const requests = await sql.query<{ id: string; vendor_id: string; status: string; store_name: string; store_slug: string }>(
      "select r.id, r.vendor_id, r.status, s.name store_name, s.slug store_slug from commerce.quote_requests r join stores s on s.vendor_id = r.vendor_id where r.group_id = $1 order by s.name", [groupId]);
    const detail = await Promise.all(requests.map(async (r) => ({
      ...r,
      quotes: await sql.query<QuoteRow>("select id, version, amount_minor, delivery_minor, currency, valid_until, lead_time_days, notes, status, created_at from commerce.quotes where request_id = $1 order by version desc", [r.id]),
      messages: await thread(sql, r.id, viewer, r.vendor_id),
    })));
    const docs = await sql.query<DocRow>("select id, file_id, label, delete_after from clinical.documents where group_id = $1 order by created_at", [groupId]);
    const order = await one<{ id: string; status: string }>(sql,
      "select o.id, o.status from commerce.orders o join commerce.quotes q on q.id = o.quote_id join commerce.quote_requests r on r.id = q.request_id where r.group_id = $1 order by o.created_at desc limit 1", [groupId]);
    return { group, requests: detail, docs, order };
  });
}

export function vendorQuoteRequests(vendorId: string, status?: string) {
  return asService((sql) =>
    sql.query<{ id: string; number: string; title: string; status: string; created_at: Date; has_health_data: boolean; latest_minor: number | null; currency: string | null }>(
      `select r.id, g.number, g.title, r.status, r.created_at, g.has_health_data,
              (select amount_minor + delivery_minor from commerce.quotes q where q.request_id = r.id order by version desc limit 1) latest_minor,
              (select currency from commerce.quotes q where q.request_id = r.id order by version desc limit 1) currency
         from commerce.quote_requests r join commerce.quote_groups g on g.id = r.group_id
        where r.vendor_id = $1 and ($2::text is null or r.status = $2) order by r.created_at desc limit 200`, [vendorId, status ?? null]));
}

/** The vendor's view of one request. Health documents are listed only while the vendor is still handling it. */
export async function vendorQuoteRequest(viewer: Viewer, vendorId: string, requestId: string) {
  return asService(async (sql) => {
    const r = await one<{ id: string; status: string; group_id: string; number: string; title: string; requirements: string; preferred_contact: string; created_at: Date; product_name: string | null; category_name: string | null; customer_name: string; customer_email: string; customer_phone: string | null }>(
      sql,
      `select r.id, r.status, g.id group_id, g.number, g.title, g.requirements, g.preferred_contact, g.created_at, p.name product_name, c.name category_name,
              u.full_name customer_name, u.email customer_email, u.phone customer_phone
         from commerce.quote_requests r join commerce.quote_groups g on g.id = r.group_id join users u on u.id = g.customer_id
         left join products p on p.id = g.product_id left join categories c on c.id = g.category_id
        where r.id = $1 and r.vendor_id = $2`, [requestId, vendorId]);
    if (!r) return null;
    const active = ACTIVE.includes(r.status);
    return {
      request: r,
      active,
      quotes: await sql.query<QuoteRow>("select id, version, amount_minor, delivery_minor, currency, valid_until, lead_time_days, notes, status, created_at from commerce.quotes where request_id = $1 order by version desc", [requestId]),
      messages: await thread(sql, requestId, viewer, vendorId),
      docs: active ? await sql.query<DocRow>("select id, file_id, label, delete_after from clinical.documents where group_id = $1 and delete_after > now() order by created_at", [r.group_id]) : [],
    };
  });
}

export function adminQuoteGroups() {
  return asService((sql) =>
    sql.query<{ id: string; number: string; title: string; status: string; created_at: Date; email: string; vendors: number; quotes: number; has_health_data: boolean }>(
      `select g.id, g.number, g.title, g.status, g.created_at, u.email, g.has_health_data,
              (select count(*)::int from commerce.quote_requests r where r.group_id = g.id) vendors,
              (select count(*)::int from commerce.quotes q join commerce.quote_requests r on r.id = q.request_id where r.group_id = g.id) quotes
         from commerce.quote_groups g join users u on u.id = g.customer_id order by g.created_at desc limit 200`));
}
