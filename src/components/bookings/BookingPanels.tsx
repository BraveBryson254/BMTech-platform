import { Card, Status } from "@/components/app/Panel";
import { ActionForm, Input, Select, TextArea } from "@/components/forms/ActionForm";
import { fmtDateTime } from "@/lib/format";
import { asService, one } from "@/server/db";
import { availableSlots } from "@/server/providers/bookings";
import { rescheduleHistory } from "@/server/providers/reschedule";
import { getSetting } from "@/server/settings";
import { rescheduleAnswerAction, rescheduleRequestAction, reviewBookingAction } from "@/app/provider/actions";

/** Hours from now until `t` (negative when past). Kept outside render for the purity rule. */
function hoursUntil(t: Date): number {
  return (t.getTime() - Date.now()) / 3600e3;
}

/**
 * Reschedule panel for either side of a booking: the open request (with the answer this side may give),
 * a form to propose a new time when allowed, and the history of changes.
 */
export async function ReschedulePanel({ bookingId, side }: { bookingId: string; side: "customer" | "provider" }) {
  const d = await asService(async (sql) => {
    const b = (await one<{ service_id: string; status: string; payment_status: string; starts: Date; reschedule_count: number }>(sql,
      "select service_id, status, payment_status, lower(slot) starts, reschedule_count from commerce.bookings where id = $1", [bookingId]))!;
    const [minHours, max] = [await getSetting(sql, "bookings.reschedule_min_hours"), await getSetting(sql, "bookings.reschedule_max")];
    const history = await rescheduleHistory(sql, bookingId);
    const open = history.find((h) => h.status === "pending");
    const canAsk = !open && ["pending_confirmation", "confirmed"].includes(b.status) && b.payment_status === "paid"
      && hoursUntil(b.starts) >= minHours && b.reschedule_count < max;
    const slots = canAsk ? (await availableSlots(sql, b.service_id, new Date(), 30)).slice(0, 60) : [];
    return { b, minHours, max, history, open, canAsk, slots };
  });
  if (!d.history.length && !d.canAsk) return null;
  const answer = (requestId: string, value: string, label: string, variant?: "secondary", note = false) => (
    <ActionForm action={rescheduleAnswerAction} submit={label} submitVariant={variant}>
      <input type="hidden" name="requestId" value={requestId} /><input type="hidden" name="answer" value={value} />
      {note && <Input label="Note (optional)" name="note" optional />}
    </ActionForm>
  );
  return (
    <Card>
      <h2 className="font-semibold">Change the time</h2>
      {d.open && (
        <div className="mt-3 rounded-[var(--radius-s)] border border-rule p-3">
          <p className="text-[0.93rem]">
            {d.open.initiator === side ? "You asked" : `The ${d.open.initiator} asked`} to move this from {fmtDateTime(d.open.from_start)} to <strong>{fmtDateTime(d.open.to_start)}</strong>.
          </p>
          <p className="mt-1 text-[0.88rem] text-ink-muted">Reason: {d.open.reason}. Answer by {fmtDateTime(d.open.respond_by)}; after that the booking keeps its time.</p>
          <div className="mt-3 grid gap-2">
            {d.open.initiator === side
              ? answer(d.open.id, "withdraw", "Withdraw request", "secondary")
              : <>{answer(d.open.id, "accept", "Accept new time")}{answer(d.open.id, "decline", "Keep the original time", "secondary", true)}</>}
          </div>
        </div>
      )}
      {d.canAsk && (
        d.slots.length ? (
          <ActionForm action={rescheduleRequestAction} submit="Ask for this time" className="mt-3">
            <input type="hidden" name="bookingId" value={bookingId} />
            <Select label="New time (Nairobi)" name="startsAt" options={d.slots.map((s) => ({ value: s.toISOString(), label: fmtDateTime(s) }))} />
            <TextArea label="Reason" name="reason" rows={2} required />
            <p className="text-[0.85rem] text-ink-muted">The other side has to agree. Payment and price stay the same. Changes close {d.minHours} hours before the appointment; at most {d.max} per booking.</p>
          </ActionForm>
        ) : <p className="mt-3 text-[0.9rem] text-ink-muted">No free times in the next 30 days.</p>
      )}
      {d.history.filter((h) => h.status !== "pending").length > 0 && (
        <ul className="mt-4 grid gap-1 text-[0.85rem] text-ink-muted">
          {d.history.filter((h) => h.status !== "pending").map((h) => (
            <li key={h.id}>{fmtDateTime(h.created_at)} · {h.initiator} asked for {fmtDateTime(h.to_start)} · <Status value={h.status} />{h.decision_note && ` — ${h.decision_note}`}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Customer review form on a completed booking, or their review once written. */
export async function ReviewPanel({ bookingId, customerId }: { bookingId: string; customerId: string }) {
  const d = await asService(async (sql) => ({
    b: await one<{ status: string; ended: Date }>(sql, "select status, upper(slot) ended from commerce.bookings where id = $1 and customer_id = $2", [bookingId, customerId]),
    review: await one<{ rating: number; body: string | null; status: string }>(sql, "select rating, body, status from reviews where booking_id = $1", [bookingId]),
    window: await getSetting(sql, "reviews.window_days"),
  }));
  if (!d.b || d.b.status !== "completed") return null;
  if (d.review) {
    return (
      <Card>
        <h2 className="font-semibold">Your review</h2>
        <p className="mt-2" aria-label={`${d.review.rating} out of 5 stars`}>{"★".repeat(d.review.rating)}{"☆".repeat(5 - d.review.rating)}</p>
        {d.review.body && <p className="mt-1 whitespace-pre-line text-[0.93rem]">{d.review.body}</p>}
        {d.review.status !== "published" && <p className="mt-2 text-[0.85rem] text-ink-muted">{d.review.status === "pending" ? "Waiting for moderation." : "Not shown publicly."}</p>}
      </Card>
    );
  }
  if (-hoursUntil(d.b.ended) > d.window * 24) return null;
  return (
    <Card>
      <h2 className="font-semibold">How was it?</h2>
      <ActionForm action={reviewBookingAction} submit="Post review" className="mt-3">
        <input type="hidden" name="bookingId" value={bookingId} />
        <Select label="Rating" name="rating" options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${"★".repeat(n)} ${n} star${n > 1 ? "s" : ""}` }))} />
        <TextArea label="Your review" name="body" rows={3} optional hint="Shown without your name. Leave out phone numbers, emails and health details." />
      </ActionForm>
    </Card>
  );
}
