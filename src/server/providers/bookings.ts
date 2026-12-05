import "server-only";
import { serviceCommission } from "@/server/commission";
import { decideRoute } from "@/server/payments/routing";
import { audit } from "@/server/audit";
import { assertProviderMember } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/session";
import { asService, asUser, one, type Sql } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import { UserError } from "@/server/errors";
import { notify, providerMembers } from "@/server/notifications/notify";
import { openBookingRefund } from "@/server/orders/refunds";
import { createIntent, registerPurpose, startCheckout, type Intent } from "@/server/payments/intents";
import { post } from "@/server/payments/ledger";
import type { ChargeResult } from "@/server/payments/provider";
import { getSetting } from "@/server/settings";
import { fmtDateTime } from "@/lib/format";
import { rateLimit } from "@/server/rate-limit";

const ACTIVE = ["held", "pending_confirmation", "confirmed", "rescheduled"];
const LEAD_MINUTES = 120; // earliest bookable slot is two hours from now
const FREE_CANCEL_HOURS = 24;

/**
 * Open slots for a service over the next `days` days, from the provider's weekly hours in their own time zone,
 * minus closed dates and anything already held or booked.
 */
export async function availableSlots(sql: Sql, serviceId: string, from: Date, days = 14): Promise<Date[]> {
  const rows = await sql.query<{ starts_at: Date }>(
    `with s as (select provider_id, duration_minutes d from services where id = $1),
     days as (select generate_series(($2::timestamptz at time zone 'Africa/Nairobi')::date, ($2::timestamptz at time zone 'Africa/Nairobi')::date + $3::int, interval '1 day')::date dt),
     slots as (
       select ((days.dt + r.start_time) at time zone r.timezone) + make_interval(mins => s.d * k) starts_at, s.d, s.provider_id
         from s join availability_rules r on r.provider_id = s.provider_id
         join days on extract(dow from days.dt) = r.weekday
         cross join lateral generate_series(0, floor(extract(epoch from r.end_time - r.start_time) / 60 / s.d)::int - 1) k
        where not exists (select 1 from availability_exceptions e where e.provider_id = s.provider_id and e.on_date = days.dt))
     select starts_at from slots
      where starts_at >= $2::timestamptz + make_interval(mins => $4::int)
        and not exists (select 1 from commerce.bookings b where b.provider_id = slots.provider_id and b.status = any($5::text[])
                         and b.slot && tstzrange(slots.starts_at, slots.starts_at + make_interval(mins => slots.d)))
      order by starts_at limit 400`,
    [serviceId, from, days, LEAD_MINUTES, ACTIVE],
  );
  return rows.map((r) => new Date(r.starts_at));
}

/** RLS decides visibility first; slot maths then runs as the service (it reads other customers' bookings). Never nested: one connection at a time. */
export async function slotsForService(viewerId: string | null, serviceId: string, days = 14) {
  const visible = await asUser(viewerId, (sql) => one(sql, "select 1 from services where id = $1", [serviceId]));
  return visible ? asService((s) => availableSlots(s, serviceId, new Date(), days)) : [];
}

/**
 * Hold a slot and start payment. The database's exclusion constraint is the final guard:
 * two people can't hold or book overlapping time with the same provider.
 */
export async function holdBooking(viewer: Viewer, serviceId: string, startsAtIso: string, deliveryMode: string, notes: string | null): Promise<{ bookingId: string; checkoutUrl: string }> {
  await rateLimit(`booking:${viewer.id}`, 20, 3600);
  const startsAt = new Date(startsAtIso);
  if (Number.isNaN(startsAt.getTime())) throw new UserError("Choose a time.", { startsAt: "Required." });
  const visible = await asUser(viewer.id, (sql) =>
    one<{ id: string; provider_id: string; category_id: string | null; price_mode: string; price_minor: number | null; currency: string; duration_minutes: number; delivery_modes: string[]; name: string }>(
      sql, "select id, provider_id, category_id, price_mode, price_minor, currency, duration_minutes, delivery_modes, name from services where id = $1", [serviceId]));
  if (!visible) throw new UserError("This service isn't available.");
  if (visible.price_mode === "quote" || visible.price_minor == null) throw new UserError("This service is priced on request. Message the provider first.");
  if (!visible.delivery_modes.includes(deliveryMode)) throw new UserError("Choose how you'd like the service delivered.", { deliveryMode: "Required." });
  if (viewer.providerIds.includes(visible.provider_id)) throw new UserError("You can't book your own service.");
  const { booking, intent } = await asService(async (sql) => {
    const open = await availableSlots(sql, serviceId, new Date(), 60);
    if (!open.some((d) => d.getTime() === startsAt.getTime())) throw new UserError("That time isn't available any more. Choose another.", { startsAt: "Taken or outside opening hours." });
    const hold = await getSetting(sql, "bookings.hold_minutes");
    const commission = await serviceCommission(sql, { providerId: visible.provider_id, serviceCategoryId: visible.category_id, amountMinor: visible.price_minor! });
    let booking: { id: string; number: string };
    try {
      booking = (await one<{ id: string; number: string }>(
        sql,
        `insert into commerce.bookings (customer_id, provider_id, service_id, slot, delivery_mode, notes, price_minor, currency, commission_minor, commission_bps, commission_rule_id, hold_expires_at)
         values ($1, $2, $3, tstzrange($4::timestamptz, $4::timestamptz + make_interval(mins => $5::int)), $6, $7, $8, $9, $10, $11, $12, now() + make_interval(mins => $13::int)) returning id, number`,
        [viewer.id, visible.provider_id, serviceId, startsAt, visible.duration_minutes, deliveryMode, notes, visible.price_minor, visible.currency, commission.minor, commission.bps, commission.ruleId, hold],
      ))!;
    } catch (err) {
      if (pgCode(err) === PG.exclusionViolation) throw new UserError("Someone just took that time. Choose another.", { startsAt: "Just taken." });
      throw err;
    }
    await sql.query("insert into commerce.booking_events (booking_id, to_status, actor_id) values ($1, 'held', $2)", [booking.id, viewer.id]);
    const intent = await createIntent(sql, { purpose: "booking", purposeId: booking.id, userId: viewer.id, amountMinor: visible.price_minor!, currency: visible.currency, route: await decideRoute(sql, "booking") });
    return { booking, intent };
  });
  return { bookingId: booking.id, checkoutUrl: await startCheckout(intent, viewer.email) };
}

async function onBookingPaid(sql: Sql, intent: Intent, result: ChargeResult) {
  const b = await one<{ id: string; number: string; status: string; provider_id: string; customer_id: string; price_minor: number; commission_minor: number; currency: string; starts: Date; service: string }>(
    sql,
    `select b.id, b.number, b.status, b.provider_id, b.customer_id, b.price_minor, b.commission_minor, b.currency, lower(b.slot) starts, s.name service
       from commerce.bookings b join services s on s.id = b.service_id where b.id = $1 for update of b`, [intent.purpose_id]);
  if (!b || b.status !== "held" && b.status !== "expired") return;
  const fee = result.feeMinor ?? 0;
  await post(sql, [
    { account: "provider_clearing", amountMinor: b.price_minor - fee },
    { account: "payment_fees", amountMinor: fee },
    { account: "provider_payable", amountMinor: -(b.price_minor - b.commission_minor), providerId: b.provider_id },
    { account: "platform_commission", amountMinor: -b.commission_minor, providerId: b.provider_id },
  ], { type: "booking", id: b.id, currency: b.currency, memo: b.number });
  if (b.status === "expired") {
    // Paid after the hold lapsed: keep it only if the slot is still free.
    try {
      await sql.query("savepoint rehold");
      await sql.query("update commerce.bookings set status = 'pending_confirmation', payment_status = 'paid', hold_expires_at = null where id = $1", [b.id]);
      await sql.query("release savepoint rehold");
    } catch (err) {
      if (pgCode(err) !== PG.exclusionViolation) throw err;
      await sql.query("rollback to savepoint rehold");
      await sql.query("update commerce.bookings set payment_status = 'paid' where id = $1", [b.id]);
      await openBookingRefund(sql, b.id, "Payment arrived after the hold ended and the time was taken", b.customer_id, "approved");
      await notify(sql, b.customer_id, { template: "booking.late_payment", title: `Booking ${b.number}: payment will be refunded`, body: "Your payment arrived after the hold ended and that time was booked by someone else. A full refund has been started.", link: "/account/bookings" });
      return;
    }
  } else {
    await sql.query("update commerce.bookings set status = 'pending_confirmation', payment_status = 'paid', hold_expires_at = null where id = $1", [b.id]);
  }
  await sql.query("insert into commerce.booking_events (booking_id, from_status, to_status) values ($1, $2, 'pending_confirmation')", [b.id, b.status]);
  await notify(sql, b.customer_id, { template: "booking.paid", title: `Booking ${b.number} paid`, body: `${b.service}, ${fmtDateTime(b.starts)}. The provider will confirm shortly.`, link: `/account/bookings/${b.id}` });
  await notify(sql, await providerMembers(sql, b.provider_id), { template: "booking.new", title: `New booking ${b.number}`, body: `${b.service}, ${fmtDateTime(b.starts)}. Please confirm.`, link: `/provider/bookings/${b.id}` });
}

registerPurpose("booking", {
  succeeded: onBookingPaid,
  async failed(sql, intent, reason) {
    const b = await one<{ customer_id: string; number: string }>(sql, "select customer_id, number from commerce.bookings where id = $1 and status = 'held'", [intent.purpose_id]);
    if (b) await notify(sql, b.customer_id, { template: "booking.payment_failed", title: `Payment for ${b.number} didn't go through`, body: `${reason.replace(/_/g, " ")}. The time stays held for a few minutes if you want to try again.`, link: `/account/bookings/${intent.purpose_id}` });
  },
});

export async function retryBookingPayment(viewer: Viewer, bookingId: string): Promise<string> {
  const intent = await asService(async (sql) => {
    const b = await one<{ price_minor: number; currency: string }>(sql, "select price_minor, currency from commerce.bookings where id = $1 and customer_id = $2 and status = 'held' and hold_expires_at > now()", [bookingId, viewer.id]);
    if (!b) throw new UserError("This hold has ended. Choose a time again.");
    return createIntent(sql, { purpose: "booking", purposeId: bookingId, userId: viewer.id, amountMinor: b.price_minor, currency: b.currency, route: await decideRoute(sql, "booking") });
  });
  return startCheckout(intent, viewer.email);
}

/** Release holds that were never paid. */
export async function expireHolds(now = new Date()): Promise<number> {
  return asService(async (sql) => {
    const rows = await sql.query<{ id: string }>("update commerce.bookings set status = 'expired' where status = 'held' and hold_expires_at <= $1 returning id", [now]);
    for (const r of rows) {
      await sql.query("insert into commerce.booking_events (booking_id, from_status, to_status, note) values ($1, 'held', 'expired', 'Hold ended unpaid')", [r.id]);
      await sql.query("update commerce.payment_intents set status = 'expired' where purpose = 'booking' and purpose_id = $1 and status in ('created', 'pending')", [r.id]);
    }
    return rows.length;
  });
}

type ProviderMove = "confirm" | "decline" | "complete" | "no_show";
const MOVES: Record<ProviderMove, { from: string[]; to: string }> = {
  confirm: { from: ["pending_confirmation"], to: "confirmed" },
  decline: { from: ["pending_confirmation", "confirmed"], to: "cancelled" },
  complete: { from: ["confirmed"], to: "completed" },
  no_show: { from: ["confirmed"], to: "no_show" },
};

export async function providerBookingAction(viewer: Viewer, bookingId: string, move: ProviderMove, note: string | null): Promise<void> {
  await asService(async (sql) => {
    const b = await one<{ provider_id: string; customer_id: string; status: string; number: string; starts: Date; payment_status: string }>(
      sql, "select provider_id, customer_id, status, number, lower(slot) starts, payment_status from commerce.bookings where id = $1 for update", [bookingId]);
    if (!b) throw new UserError("Booking not found.");
    assertProviderMember(viewer, b.provider_id);
    const m = MOVES[move];
    if (!m.from.includes(b.status)) throw new UserError(`A booking that is ${b.status.replace(/_/g, " ")} can't be changed that way.`);
    if ((move === "complete" || move === "no_show") && b.starts > new Date()) throw new UserError("You can mark this after the appointment starts.");
    if (move === "decline" && !note?.trim()) throw new UserError("Tell the customer why.", { note: "Required." });
    if (move === "confirm" && !(await one(sql, "select 1 from commerce.bookings b join services s on s.id = b.service_id where b.id = $1 and app.service_visible(s)", [bookingId]))) {
      throw new UserError("This service isn't currently listable (check your licence and service status), so it can't be confirmed.");
    }
    await sql.query("update commerce.bookings set status = $2, cancelled_reason = $3 where id = $1", [bookingId, m.to, move === "decline" ? note : null]);
    await sql.query("insert into commerce.booking_events (booking_id, from_status, to_status, actor_id, note) values ($1, $2, $3, $4, $5)", [bookingId, b.status, m.to, viewer.id, note]);
    if (move === "decline" && b.payment_status === "paid") await openBookingRefund(sql, bookingId, `Declined by provider: ${note}`, b.customer_id, "approved");
    const copy: Record<ProviderMove, string> = {
      confirm: `Confirmed for ${fmtDateTime(b.starts)}.`,
      decline: `The provider can't take this booking: ${note}. A full refund has been started.`,
      complete: "Marked as completed. Thank you for booking through BMTech.",
      no_show: "The provider recorded that the appointment didn't take place. Contact BMTech if that's wrong.",
    };
    await notify(sql, b.customer_id, { template: `booking.${move}`, title: `Booking ${b.number}`, body: copy[move], link: `/account/bookings/${bookingId}` });
    await audit(sql, { actorId: viewer.id, actorKind: "user", action: `booking.${move}`, targetType: "booking", targetId: bookingId });
  });
}

/** Customer cancels. Unpaid holds just end; paid bookings are refunded in full when cancelled at least 24 hours ahead, otherwise finance reviews. */
export async function cancelBooking(viewer: Viewer, bookingId: string, reason: string): Promise<"released" | "refund_started" | "refund_requested"> {
  return asService(async (sql) => {
    const b = await one<{ provider_id: string; status: string; number: string; starts: Date; payment_status: string }>(
      sql, "select provider_id, status, number, lower(slot) starts, payment_status from commerce.bookings where id = $1 and customer_id = $2 for update", [bookingId, viewer.id]);
    if (!b) throw new UserError("Booking not found.");
    if (!ACTIVE.includes(b.status)) throw new UserError("This booking can't be cancelled.");
    if (b.starts <= new Date()) throw new UserError("This appointment has already started.");
    const text = reason.trim() || "Cancelled by customer";
    await sql.query("update commerce.bookings set status = 'cancelled', cancelled_reason = $2 where id = $1", [bookingId, text]);
    await sql.query("insert into commerce.booking_events (booking_id, from_status, to_status, actor_id, note) values ($1, $2, 'cancelled', $3, $4)", [bookingId, b.status, viewer.id, text]);
    await sql.query("update commerce.payment_intents set status = 'cancelled' where purpose = 'booking' and purpose_id = $1 and status in ('created', 'pending')", [bookingId]);
    if (b.payment_status !== "paid") return "released";
    const early = b.starts.getTime() - Date.now() >= FREE_CANCEL_HOURS * 3600e3;
    await openBookingRefund(sql, bookingId, early ? `Cancelled ${FREE_CANCEL_HOURS}+ hours ahead: ${text}` : `Late cancellation: ${text}`, viewer.id, early ? "approved" : "requested");
    await notify(sql, await providerMembers(sql, b.provider_id), { template: "booking.cancelled", title: `Booking ${b.number} cancelled`, body: `The customer cancelled ${fmtDateTime(b.starts)}.`, link: `/provider/bookings/${bookingId}` });
    return early ? "refund_started" : "refund_requested";
  });
}

