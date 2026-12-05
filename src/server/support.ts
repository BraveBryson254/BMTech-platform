import "server-only";
import { z } from "zod";
import { audit } from "@/server/audit";
import { requirePermission } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, asUser, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { adminsWith, notify } from "@/server/notifications/notify";
import { rateLimit } from "@/server/rate-limit";
import { getSetting } from "@/server/settings";
import { optionalText, parseForm, text } from "@/server/validation";

export const TOPICS = { order: "An order", booking: "A booking", quotation: "A quotation", payment: "A payment or refund", account: "My account",
  vendor: "Selling on BMTech", provider: "Offering services", complaint: "A complaint", other: "Something else" } as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
const STAFF_STATUSES = ["open", "in_progress", "awaiting_customer", "resolved", "closed"] as const;

const ticketSchema = z.object({
  topic: z.enum(Object.keys(TOPICS) as [keyof typeof TOPICS], "Choose what this is about."),
  subject: text(4, 140, "Subject"),
  refNumber: optionalText(40),
  body: text(10, 5000, "Message"),
});

/** Complaints start at high priority; everything else at normal. Staff adjust from there. */
export async function openTicket(viewer: Viewer, data: FormData): Promise<string> {
  await rateLimit(`ticket:${viewer.id}`, 10, 86400);
  const input = parseForm(ticketSchema, data);
  return asService(async (sql) => {
    const max = await getSetting(sql, "support.max_open_per_customer");
    const open = (await one<{ n: number }>(sql, "select count(*)::int n from support_tickets where user_id = $1 and status not in ('resolved', 'closed')", [viewer.id]))!.n;
    if (open >= max) throw new UserError(`You have ${open} open requests. Reply on one of those, or wait until one is resolved.`);
    const t = (await one<{ id: string; number: string }>(sql,
      `insert into support_tickets (user_id, topic, subject, ref_number, priority, last_customer_message_at)
       values ($1, $2, $3, $4, $5, now()) returning id, number`,
      [viewer.id, input.topic, input.subject, input.refNumber?.toUpperCase() ?? null, input.topic === "complaint" ? "high" : "normal"]))!;
    await sql.query("insert into ticket_messages (ticket_id, author_id, body) values ($1, $2, $3)", [t.id, viewer.id, input.body]);
    await notify(sql, viewer.id, { template: "support.opened", title: `We received ${t.number}`, body: "Our team will reply here and by email.", link: `/account/support/${t.id}` });
    await notify(sql, await adminsWith(sql, "support.manage"), { template: "support.new", title: `New request ${t.number}: ${input.subject}`, body: TOPICS[input.topic], link: `/admin/support/${t.id}` });
    return t.id;
  });
}

/** Customer reply. A reply on a resolved ticket reopens it; closed tickets stay closed. */
export async function customerReply(viewer: Viewer, ticketId: string, body: string): Promise<void> {
  await rateLimit(`ticket-reply:${viewer.id}`, 60, 3600);
  const msg = parseForm(z.object({ body: text(1, 5000, "Message") }), { body }).body;
  await asService(async (sql) => {
    const t = await one<{ status: string; number: string; assigned_to: string | null }>(sql,
      "select status, number, assigned_to from support_tickets where id = $1 and user_id = $2 for update", [ticketId, viewer.id]);
    if (!t) throw new UserError("Request not found.");
    if (t.status === "closed") throw new UserError("This request is closed. Open a new one if you still need help.");
    await sql.query("insert into ticket_messages (ticket_id, author_id, body) values ($1, $2, $3)", [ticketId, viewer.id, msg]);
    await sql.query(`update support_tickets set last_customer_message_at = now(),
                     status = case when status in ('awaiting_customer', 'resolved') then 'open' else status end where id = $1`, [ticketId]);
    const to = t.assigned_to ? [t.assigned_to] : await adminsWith(sql, "support.manage");
    await notify(sql, to, { template: "support.customer_reply", title: `Customer replied on ${t.number}`, body: msg.slice(0, 140), link: `/admin/support/${ticketId}` });
  });
}

async function lockTicket(sql: Sql, id: string) {
  const t = await one<{ id: string; user_id: string; number: string; status: string; priority: Priority; assigned_to: string | null; first_response_at: Date | null }>(sql,
    "select id, user_id, number, status, priority, assigned_to, first_response_at from support_tickets where id = $1 for update", [id]);
  if (!t) throw new UserError("Ticket not found.");
  return t;
}

/** Staff reply or internal note. A public reply waits on the customer unless staff pick another status. */
export async function staffReply(ticketId: string, body: string, internal: boolean): Promise<void> {
  const viewer = await requirePermission("support.manage");
  const msg = parseForm(z.object({ body: text(1, 5000, "Message") }), { body }).body;
  await asService(async (sql) => {
    const t = await lockTicket(sql, ticketId);
    if (t.status === "closed" && !internal) throw new UserError("This ticket is closed. Add an internal note instead.");
    await sql.query("insert into ticket_messages (ticket_id, author_id, is_staff, internal, body) values ($1, $2, true, $3, $4)", [ticketId, viewer.id, internal, msg]);
    if (!internal) {
      await sql.query(`update support_tickets set first_response_at = coalesce(first_response_at, now()), assigned_to = coalesce(assigned_to, $2),
                       status = case when status in ('open', 'in_progress', 'escalated') then 'awaiting_customer' else status end where id = $1`, [ticketId, viewer.id]);
      await notify(sql, t.user_id, { template: "support.reply", title: `BMTech replied on ${t.number}`, body: msg.slice(0, 200), link: `/account/support/${ticketId}` });
    }
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: internal ? "support.note" : "support.reply", targetType: "support_ticket", targetId: ticketId });
  });
}

const updateSchema = z.object({
  status: z.enum(STAFF_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  assignee: z.union([z.literal("me"), z.literal("none"), z.string().uuid()]).optional(),
  resolution: optionalText(2000),
});

/** Status, priority and assignment. Resolving requires a written resolution the customer sees. */
export async function updateTicket(ticketId: string, data: FormData | Record<string, unknown>): Promise<void> {
  const viewer = await requirePermission("support.manage");
  const input = parseForm(updateSchema, data);
  await asService(async (sql) => {
    const t = await lockTicket(sql, ticketId);
    let assignee: string | null | undefined;
    if (input.assignee === "me") assignee = viewer.id;
    else if (input.assignee === "none") assignee = null;
    else if (input.assignee) {
      const ok = await one(sql, `select 1 from admin_roles ar join role_permissions rp on rp.role_code = ar.role_code join users u on u.id = ar.user_id
                                  where ar.user_id = $1 and rp.permission_code = 'support.manage' and u.status = 'active'`, [input.assignee]);
      if (!ok) throw new UserError("That person can't take support tickets.");
      assignee = input.assignee;
    }
    if (input.status === "resolved" && !input.resolution) throw new UserError("Write the resolution the customer will see.", { resolution: "Required to resolve." });
    await sql.query(
      `update support_tickets set status = coalesce($2, status), priority = coalesce($3, priority),
              assigned_to = case when $4 then $5::uuid else assigned_to end,
              resolution = case when $2 = 'resolved' then $6 else resolution end,
              resolved_at = case when $2 in ('resolved', 'closed') then coalesce(resolved_at, now()) when $2 is not null then null else resolved_at end
        where id = $1`,
      [ticketId, input.status ?? null, input.priority ?? null, assignee !== undefined, assignee ?? null, input.resolution ?? null]);
    if (input.status === "resolved") {
      await sql.query("insert into ticket_messages (ticket_id, author_id, is_staff, body) values ($1, $2, true, $3)", [ticketId, viewer.id, `Resolved: ${input.resolution}`]);
      await notify(sql, t.user_id, { template: "support.resolved", title: `${t.number} resolved`, body: input.resolution!.slice(0, 200), link: `/account/support/${ticketId}` });
    }
    if (assignee && assignee !== viewer.id) await notify(sql, assignee, { template: "support.assigned", title: `${t.number} assigned to you`, body: `Priority ${input.priority ?? t.priority}`, link: `/admin/support/${ticketId}` });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "support.update", targetType: "support_ticket", targetId: ticketId,
      before: { status: t.status, priority: t.priority, assigned_to: t.assigned_to }, after: { status: input.status, priority: input.priority, assigned_to: assignee } });
  });
}

/**
 * Escalation hands a ticket to people who can act beyond support (orders, finance or verification),
 * without giving support staff those permissions.
 */
export const ESCALATE_TO = { "orders.manage": "Operations (orders, bookings, quotations)", "finance.manage": "Finance (payments, refunds)", "providers.verify": "Verification", "customers.manage": "Account administration" } as const;

export async function escalateTicket(ticketId: string, to: keyof typeof ESCALATE_TO, reason: string): Promise<void> {
  const viewer = await requirePermission("support.manage");
  if (!(to in ESCALATE_TO)) throw new UserError("Choose who to escalate to.");
  const why = parseForm(z.object({ reason: text(10, 1000, "Reason") }), { reason }).reason;
  await asService(async (sql) => {
    const t = await lockTicket(sql, ticketId);
    if (["resolved", "closed"].includes(t.status)) throw new UserError("Reopen the ticket before escalating it.");
    await sql.query(`update support_tickets set status = 'escalated', escalated_at = now(), escalation_reason = $2,
                     priority = case when priority in ('low', 'normal') then 'high' else priority end where id = $1`, [ticketId, `${ESCALATE_TO[to]}: ${why}`]);
    await sql.query("insert into ticket_messages (ticket_id, author_id, is_staff, internal, body) values ($1, $2, true, true, $3)", [ticketId, viewer.id, `Escalated to ${ESCALATE_TO[to]}: ${why}`]);
    await notify(sql, await adminsWith(sql, to), { template: "support.escalated", title: `Escalated: ${t.number}`, body: why.slice(0, 200), link: `/admin/support/${ticketId}` });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: "support.escalate", targetType: "support_ticket", targetId: ticketId, after: { to, reason: why } });
  });
}

export interface TicketRow {
  id: string; number: string; topic: keyof typeof TOPICS; subject: string; ref_number: string | null; status: string; priority: Priority;
  customer: string; email: string; assignee: string | null; created_at: Date; updated_at: Date; first_response_at: Date | null; overdue: boolean;
}

export async function ticketQueue(filter: { view?: string; q?: string; assignee?: string } = {}): Promise<TicketRow[]> {
  const viewer = await requirePermission("support.manage");
  return asService(async (sql) => {
    const hours = await getSetting(sql, "support.first_response_hours");
    const view = filter.view ?? "active";
    const where = {
      active: "t.status not in ('resolved', 'closed')", mine: "t.assigned_to = $3::uuid and t.status not in ('resolved', 'closed')",
      unassigned: "t.assigned_to is null and t.status not in ('resolved', 'closed')", escalated: "t.status = 'escalated'",
      complaints: "t.topic = 'complaint' and t.status not in ('closed')", done: "t.status in ('resolved', 'closed')",
    }[view] ?? "true";
    return sql.query<TicketRow>(
      `select t.id, t.number, t.topic, t.subject, t.ref_number, t.status, t.priority, u.full_name customer, u.email, a.full_name assignee,
              t.created_at, t.updated_at, t.first_response_at,
              (t.first_response_at is null and t.status not in ('resolved', 'closed') and t.created_at < now() - make_interval(hours => $1)) overdue
         from support_tickets t join users u on u.id = t.user_id left join users a on a.id = t.assigned_to
        where ${where} and ($2::text is null or t.number ilike '%' || $2 || '%' or t.subject ilike '%' || $2 || '%' or u.email ilike '%' || $2 || '%' or t.ref_number ilike '%' || $2 || '%')
        order by case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.created_at
        limit 200`, view === "mine" ? [hours, filter.q?.trim() || null, viewer.id] : [hours, filter.q?.trim() || null]);
  });
}

export async function staffTicket(ticketId: string) {
  await requirePermission("support.manage");
  return asService(async (sql) => {
    const t = await one<TicketRow & { user_id: string; phone: string | null; resolution: string | null; escalation_reason: string | null; assigned_to: string | null }>(sql,
      `select t.*, u.full_name customer, u.email, u.phone, a.full_name assignee, false overdue
         from support_tickets t join users u on u.id = t.user_id left join users a on a.id = t.assigned_to where t.id = $1`, [ticketId]);
    if (!t) return null;
    const messages = await sql.query<{ id: number; body: string; is_staff: boolean; internal: boolean; author: string; created_at: Date }>(
      "select m.id, m.body, m.is_staff, m.internal, u.full_name author, m.created_at from ticket_messages m join users u on u.id = m.author_id where ticket_id = $1 order by m.id", [ticketId]);
    const staff = await sql.query<{ id: string; full_name: string }>(
      `select distinct u.id, u.full_name from admin_roles ar join role_permissions rp on rp.role_code = ar.role_code join users u on u.id = ar.user_id
        where rp.permission_code = 'support.manage' and u.status = 'active' order by u.full_name`);
    const others = await sql.query<{ id: string; number: string; subject: string; status: string; created_at: Date }>(
      "select id, number, subject, status, created_at from support_tickets where user_id = $1 and id <> $2 order by created_at desc limit 10", [t.user_id, ticketId]);
    return { t, messages, staff, others };
  });
}

/** Customer views run under RLS, so internal notes are invisible by policy, not by filtering in code. */
export async function myTickets(viewer: Viewer) {
  return asUser(viewer.id, (sql) => sql.query<{ id: string; number: string; subject: string; topic: keyof typeof TOPICS; status: string; updated_at: Date }>(
    "select id, number, subject, topic, status, updated_at from support_tickets order by updated_at desc limit 100"));
}

export async function myTicket(viewer: Viewer, id: string) {
  return asUser(viewer.id, async (sql) => {
    const t = await one<{ id: string; number: string; subject: string; topic: keyof typeof TOPICS; ref_number: string | null; status: string; resolution: string | null; created_at: Date }>(sql,
      "select id, number, subject, topic, ref_number, status, resolution, created_at from support_tickets where id = $1", [id]);
    if (!t) return null;
    const messages = await sql.query<{ id: number; body: string; is_staff: boolean; created_at: Date }>(
      "select id, body, is_staff, created_at from ticket_messages where ticket_id = $1 order by id", [id]);
    return { t, messages };
  });
}
