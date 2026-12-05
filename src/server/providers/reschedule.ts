import "server-only";
import type { Viewer } from "@/server/auth/session";
import { asService, one, type Sql } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import { UserError } from "@/server/errors";
import { notify, providerMembers } from "@/server/notifications/notify";
import { rateLimit } from "@/server/rate-limit";
import { getSetting } from "@/server/settings";
import { fmtDateTime } from "@/lib/format";
import { audit } from "@/server/audit";
import { availableSlots } from "./bookings";

/**
 * Rescheduling. Either side proposes a new time; the other side accepts or declines before the deadline.
 * Accepting moves the same booking (same payment, same price, same commission), and the database's no-overlap
 * constraint makes a double booking impossible even if two changes race.
 */
const MOVABLE = ["pending_confirmation", "confirmed"];

type Booking = { id: string; number: string; customer_id: string; provider_id: string; service_id: string; status: string; payment_status: string; starts: Date; ends: Date; reschedule_count: number };

async function load(sql: Sql, bookingId: string): Promise<Booking | null> {
  return one<Booking>(sql,
    `select id, number, customer_id, provider_id, service_id, status, payment_status, lower(slot) starts, upper(slot) ends, reschedule_count
       from commerce.bookings where id = $1 for update`, [bookingId]);
}

function sideOf(viewer: Viewer, b: Booking): "customer" | "provider" | null {
  if (b.customer_id === viewer.id) return "customer";
  if (viewer.providerIds.includes(b.provider_id)) return "provider";
  return null;
}

export async function requestReschedule(viewer: Viewer, bookingId: string, startsAtIso: string, reason: string): Promise<string> {
  await rateLimit(`reschedule:${viewer.id}`, 10, 3600);
  const startsAt = new Date(startsAtIso);
  if (Number.isNaN(startsAt.getTime())) throw new UserError("Choose a new time.", { startsAt: "Required." });
  if (reason.trim().length < 5) throw new UserError("Tell the other side why.", { reason: "At least 5 characters." });
  return asService(async (sql) => {
    const b = await load(sql, bookingId);
    const side = b && sideOf(viewer, b);
    if (!b || !side) throw new UserError("Booking not found.");
    if (!MOVABLE.includes(b.status) || b.payment_status !== "paid") throw new UserError("Only paid, upcoming bookings can be moved.");
    const [minHours, max, respondHours] = [await getSetting(sql, "bookings.reschedule_min_hours"), await getSetting(sql, "bookings.reschedule_max"), await getSetting(sql, "bookings.reschedule_response_hours")];
    if (b.starts.getTime() - Date.now() < minHours * 3600e3) throw new UserError(`Changes must be asked for at least ${minHours} hours before the appointment. Contact the other side or BMTech support.`);
    if (b.reschedule_count >= max) throw new UserError(`This booking has already been moved ${max} times.`);
    if (await one(sql, "select 1 from commerce.booking_reschedules where booking_id = $1 and status = 'pending'", [bookingId])) throw new UserError("A change is already waiting for an answer.");
    const free = await availableSlots(sql, b.service_id, new Date(), 60);
    if (!free.some((d) => d.getTime() === startsAt.getTime())) throw new UserError("That time isn't available. Choose another.", { startsAt: "Taken or outside opening hours." });
    const duration = b.ends.getTime() - b.starts.getTime();
    const respondBy = new Date(Math.min(Date.now() + respondHours * 3600e3, b.starts.getTime(), startsAt.getTime()));
    const r = (await one<{ id: string }>(sql,
      `insert into commerce.booking_reschedules (booking_id, initiator, requested_by, from_slot, to_slot, reason, respond_by)
       values ($1, $2, $3, tstzrange($4, $5), tstzrange($6, $7), $8, $9) returning id`,
      [bookingId, side, viewer.id, b.starts, b.ends, startsAt, new Date(startsAt.getTime() + duration), reason.trim(), respondBy]))!;
    const body = `Proposed: ${fmtDateTime(startsAt)} instead of ${fmtDateTime(b.starts)}. Reason: ${reason.trim()}. Please answer by ${fmtDateTime(respondBy)}.`;
    if (side === "customer") await notify(sql, await providerMembers(sql, b.provider_id), { template: "reschedule.requested", title: `Change requested for ${b.number}`, body, link: `/provider/bookings/${bookingId}` });
    else await notify(sql, b.customer_id, { template: "reschedule.requested", title: `New time proposed for ${b.number}`, body, link: `/account/bookings/${bookingId}` });
    return r.id;
  });
}

export async function answerReschedule(viewer: Viewer, requestId: string, answer: "accept" | "decline" | "withdraw", note: string | null): Promise<void> {
  // The lapse must commit, so the conflict is reported after the transaction ends.
  const conflict = await asService(async (sql): Promise<boolean> => {
    const r = await one<{ booking_id: string; initiator: string; requested_by: string; to_slot_start: Date; status: string; respond_by: Date }>(sql,
      "select booking_id, initiator, requested_by, lower(to_slot) to_slot_start, status, respond_by from commerce.booking_reschedules where id = $1 for update", [requestId]);
    if (!r) throw new UserError("Request not found.");
    const b = (await load(sql, r.booking_id))!;
    const side = sideOf(viewer, b);
    if (!side) throw new UserError("Request not found.");
    if (r.status !== "pending") throw new UserError("This request has already been answered.");
    if (answer === "withdraw") {
      if (side !== r.initiator) throw new UserError("Only the side that asked can withdraw it.");
    } else {
      if (side === r.initiator) throw new UserError("The other side answers this request.");
      if (r.respond_by <= new Date()) throw new UserError("The time to answer has passed.");
    }
    if (answer === "accept") {
      if (!MOVABLE.includes(b.status)) throw new UserError("This booking can no longer be moved.");
      try {
        await sql.query("savepoint move");
        await sql.query(
          `update commerce.bookings set slot = (select to_slot from commerce.booking_reschedules where id = $2), reschedule_count = reschedule_count + 1,
                  status = case when $3 = 'provider' and status = 'pending_confirmation' then 'confirmed' else status end
            where id = $1`, [b.id, requestId, side]);
        await sql.query("release savepoint move");
      } catch (err) {
        await sql.query("rollback to savepoint move");
        if (pgCode(err) === PG.exclusionViolation) {
          await sql.query("update commerce.booking_reschedules set status = 'lapsed', decided_at = now(), decision_note = 'Time no longer free' where id = $1", [requestId]);
          return true;
        }
        throw err;
      }
      await sql.query("insert into commerce.booking_events (booking_id, from_status, to_status, actor_id, note) values ($1, $2, $2, $3, $4)",
        [b.id, b.status, viewer.id, `Rescheduled from ${fmtDateTime(b.starts)} to ${fmtDateTime(r.to_slot_start)} (asked by the ${r.initiator})`]);
    }
    const status = { accept: "accepted", decline: "declined", withdraw: "withdrawn" }[answer];
    await sql.query("update commerce.booking_reschedules set status = $2, decided_by = $3, decided_at = now(), decision_note = $4 where id = $1", [requestId, status, viewer.id, note?.trim() || null]);
    if (answer !== "withdraw") {
      const title = answer === "accept" ? `${b.number} moved to ${fmtDateTime(r.to_slot_start)}` : `Change to ${b.number} declined`;
      const body = answer === "accept" ? "The new time is confirmed. Your payment carries over." : `The booking stays at ${fmtDateTime(b.starts)}.${note?.trim() ? ` Note: ${note.trim()}` : ""}`;
      if (r.initiator === "customer") await notify(sql, b.customer_id, { template: `reschedule.${status}`, title, body, link: `/account/bookings/${b.id}` });
      else await notify(sql, await providerMembers(sql, b.provider_id), { template: `reschedule.${status}`, title, body, link: `/provider/bookings/${b.id}` });
    }
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: `booking.reschedule_${status}`, targetType: "booking", targetId: b.id });
    return false;
  });
  if (conflict) throw new UserError("That time has just been taken, so the change can't be made. Propose another time.");
}

/** Requests nobody answered in time lapse; the booking keeps its original time. */
export async function lapseReschedules(now = new Date()): Promise<number> {
  return asService(async (sql) => {
    const rows = await sql.query<{ id: string; booking_id: string; initiator: string; customer_id: string; provider_id: string; number: string }>(
      `update commerce.booking_reschedules r set status = 'lapsed', decided_at = now(), decision_note = 'No answer in time'
         from commerce.bookings b where b.id = r.booking_id and r.status = 'pending' and r.respond_by <= $1
       returning r.id, r.booking_id, r.initiator, b.customer_id, b.provider_id, b.number`, [now]);
    for (const r of rows) {
      const msg = { template: "reschedule.lapsed", title: `No answer on the change to ${r.number}`, body: "The booking keeps its original time." };
      if (r.initiator === "customer") await notify(sql, r.customer_id, { ...msg, link: `/account/bookings/${r.booking_id}` });
      else await notify(sql, await providerMembers(sql, r.provider_id), { ...msg, link: `/provider/bookings/${r.booking_id}` });
    }
    return rows.length;
  });
}

export async function rescheduleHistory(sql: Sql, bookingId: string) {
  return sql.query<{ id: string; initiator: string; from_start: Date; to_start: Date; reason: string; status: string; respond_by: Date; created_at: Date; decision_note: string | null }>(
    `select id, initiator, lower(from_slot) from_start, lower(to_slot) to_start, reason, status, respond_by, created_at, decision_note
       from commerce.booking_reschedules where booking_id = $1 order by created_at desc`, [bookingId]);
}
