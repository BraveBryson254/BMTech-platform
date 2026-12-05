import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import { asService, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { notify } from "@/server/notifications/notify";
import { parseForm, text } from "@/server/validation";

export interface CustomerRow {
  id: string; full_name: string; email: string; phone: string | null; country: string; status: string; created_at: Date;
  orders: number; bookings: number; open_tickets: number; is_admin: boolean;
}

/** Search by name, email, phone, or an order/booking/ticket number. */
export async function searchCustomers(q: string | null, status: string | null = null): Promise<CustomerRow[]> {
  await requirePermission("customers.manage");
  const term = q?.trim() || null;
  return asService((sql) => sql.query<CustomerRow>(
    `select u.id, u.full_name, u.email::text, u.phone, u.country, u.status, u.created_at,
            (select count(*)::int from commerce.orders o where o.customer_id = u.id) orders,
            (select count(*)::int from commerce.bookings b where b.customer_id = u.id) bookings,
            (select count(*)::int from support_tickets t where t.user_id = u.id and t.status not in ('resolved', 'closed')) open_tickets,
            exists (select 1 from admin_roles ar where ar.user_id = u.id) is_admin
       from users u
      where u.status <> 'deleted' and ($2::text is null or u.status = $2)
        and ($1::text is null or u.full_name ilike '%' || $1 || '%' or u.email ilike '%' || $1 || '%' or regexp_replace(coalesce(u.phone, ''), '\\D', '', 'g') like '%' || nullif(regexp_replace($1, '\\D', '', 'g'), '') || '%'
             or exists (select 1 from commerce.orders o where o.customer_id = u.id and o.number ilike $1 || '%')
             or exists (select 1 from commerce.bookings b where b.customer_id = u.id and b.number ilike $1 || '%')
             or exists (select 1 from support_tickets t where t.user_id = u.id and t.number ilike $1 || '%'))
      order by u.created_at desc limit 100`, [term, status]));
}

/**
 * A customer's profile and histories. Money columns are what they paid, not internal splits;
 * no vendor or professional verification documents are included.
 */
export async function customerProfile(id: string) {
  await requirePermission("customers.manage");
  return asService(async (sql) => {
    const u = await one<{ id: string; full_name: string; email: string; phone: string | null; country: string; status: string; status_reason: string | null;
      status_changed_at: Date | null; changed_by: string | null; created_at: Date; is_admin: boolean }>(sql,
      `select u.id, u.full_name, u.email::text, u.phone, u.country, u.status, u.status_reason, u.status_changed_at, c.full_name changed_by, u.created_at,
              exists (select 1 from admin_roles ar where ar.user_id = u.id) is_admin
         from users u left join users c on c.id = u.status_changed_by where u.id = $1 and u.status <> 'deleted'`, [id]);
    if (!u) return null;
    const [orders, bookings, quotes, tickets, notes, events, owns] = await Promise.all([
      sql.query<{ id: string; number: string; status: string; payment_status: string; total_minor: number; currency: string; created_at: Date }>(
        "select id, number, status, payment_status, total_minor, currency, created_at from commerce.orders where customer_id = $1 order by created_at desc limit 50", [id]),
      sql.query<{ id: string; number: string; status: string; payment_status: string; price_minor: number; currency: string; starts: Date; service: string }>(
        `select b.id, b.number, b.status, b.payment_status, b.price_minor, b.currency, lower(b.slot) starts, s.name service
           from commerce.bookings b join services s on s.id = b.service_id where b.customer_id = $1 order by lower(b.slot) desc limit 50`, [id]),
      sql.query<{ id: string; number: string; status: string; created_at: Date }>(
        "select id, number, status, created_at from commerce.quote_groups where customer_id = $1 order by created_at desc limit 50", [id]),
      sql.query<{ id: string; number: string; subject: string; status: string; priority: string; created_at: Date }>(
        "select id, number, subject, status, priority, created_at from support_tickets where user_id = $1 order by created_at desc limit 50", [id]),
      sql.query<{ id: number; body: string; author: string; created_at: Date }>(
        "select n.id, n.body, a.full_name author, n.created_at from customer_notes n join users a on a.id = n.author_id where n.user_id = $1 order by n.created_at desc", [id]),
      sql.query<{ action: string; actor: string | null; reason: string | null; created_at: Date }>(
        `select e.action, a.full_name actor, e.reason, e.created_at from audit.events e left join users a on a.id = e.actor_id
          where e.target_type = 'user' and e.target_id = $1 order by e.id desc limit 30`, [id]),
      sql.query<{ kind: string; name: string; id: string }>(
        `select 'vendor' kind, v.trading_name name, v.id from vendor_members m join vendors v on v.id = m.vendor_id where m.user_id = $1
         union all select 'provider', p.display_name, p.id from provider_members m join providers p on p.id = m.provider_id where m.user_id = $1`, [id]),
    ]);
    return { u, orders, bookings, quotes, tickets, notes, events, owns };
  });
}

const statusSchema = z.object({ action: z.enum(["suspend", "reactivate"]), reason: text(10, 500, "Reason") });

/**
 * Suspending signs the person out everywhere (sessions are deleted) and stops them signing in; data, orders and
 * bookings are kept. Admin accounts can only be suspended by a Super Admin, and nobody can suspend themselves.
 */
export async function setCustomerStatus(id: string, data: FormData | Record<string, unknown>): Promise<void> {
  const viewer = await requirePermission("customers.manage");
  const input = parseForm(statusSchema, data);
  if (id === viewer.id) throw new UserError("You can't change your own account status.");
  await asService(async (sql) => {
    const u = await one<{ status: string; is_admin: boolean }>(sql,
      "select status, exists (select 1 from admin_roles ar where ar.user_id = u.id) is_admin from users u where id = $1 and status <> 'deleted' for update", [id]);
    if (!u) throw new UserError("Account not found.");
    if (u.is_admin && !(await one(sql, "select 1 from admin_roles where user_id = $1 and role_code = 'super_admin'", [viewer.id]))) throw new UserError("Only a Super Admin can change an admin's account status.");
    const to = input.action === "suspend" ? "suspended" : "active";
    if (u.status === to) throw new UserError(to === "suspended" ? "This account is already suspended." : "This account is already active.");
    await sql.query("update users set status = $2, status_reason = $3, status_changed_at = now(), status_changed_by = $4 where id = $1", [id, to, input.reason, viewer.id]);
    if (to === "suspended") await sql.query("delete from sessions where user_id = $1", [id]);
    else await notify(sql, id, { template: "account.reactivated", title: "Your BMTech account is active again", body: "You can sign in as usual.", link: "/account", only: ["email"] });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: `customer.${input.action}`, targetType: "user", targetId: id, before: { status: u.status }, after: { status: to }, reason: input.reason });
  });
}

/** Staff-only notes on a customer; append-only, never shown to the customer. */
export async function addCustomerNote(id: string, body: string): Promise<void> {
  const viewer = await requirePermission("customers.manage");
  const note = parseForm(z.object({ body: text(2, 2000, "Note") }), { body }).body;
  await asService(async (sql) => {
    if (!(await one(sql, "select 1 from users where id = $1 and status <> 'deleted'", [id]))) throw new UserError("Account not found.");
    await sql.query("insert into customer_notes (user_id, author_id, body) values ($1, $2, $3)", [id, viewer.id, note]);
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "customer.note", targetType: "user", targetId: id });
  });
}
