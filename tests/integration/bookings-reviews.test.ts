import { beforeAll, describe, expect, it } from "vitest";
import { asService, one } from "@/server/db";
import { applyResult } from "@/server/payments/intents";
import { availableSlots, holdBooking, providerBookingAction } from "@/server/providers/bookings";
import { revokeLicence } from "@/server/providers/onboarding";
import { answerReschedule, lapseReschedules, requestReschedule } from "@/server/providers/reschedule";
import { addToCart } from "@/server/orders/cart";
import { placeOrder } from "@/server/orders/checkout";
import { advanceVendorOrder, confirmDelivery } from "@/server/orders/fulfilment";
import { moderateReview, providerReviews, reportReview, reviewBooking, reviewOrderItem } from "@/server/reviews";
import { runVendorDocumentExpiry, submitVendorApplication } from "@/server/vendors/onboarding";
import { installFakePayments, type FakeProvider } from "../helpers/fakePayments";
import { form, pdfFile } from "../helpers/files";
import { makeProduct, makeProvider, makeService, makeUser, makeVendor, uniq } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let pay: FakeProvider;
let superId: string;
beforeAll(async () => {
  pay = installFakePayments();
  superId = (await makeUser({ role: "super_admin" })).id;
});

const setting = (key: string, value: unknown) => asService((sql) => sql.query("update settings set value = $2::jsonb where key = $1", [key, JSON.stringify(value)]));
const slotsAfter = async (serviceId: string, hours: number) => (await asService((sql) => availableSlots(sql, serviceId, new Date(), 14))).filter((d) => d.getTime() > Date.now() + hours * 3600e3);
const bookingRow = (id: string) => asService((sql) => one<{ starts: Date; status: string; reschedule_count: number }>(sql, "select lower(slot) starts, status, reschedule_count from commerce.bookings where id = $1", [id]));

async function paidBookingAt(serviceId: string, slot: Date, customerId?: string) {
  const customer = customerId ?? (await makeUser()).id;
  const { bookingId } = await holdBooking(await actAs(customer), serviceId, slot.toISOString(), "in_person", null);
  const intent = (await asService((sql) => one<{ reference: string; amount_minor: number }>(sql, "select reference, amount_minor from commerce.payment_intents where purpose_id = $1 and status in ('created', 'pending')", [bookingId])))!;
  pay.succeed(intent.reference, Number(intent.amount_minor));
  await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
  return { bookingId, customer };
}

async function completedBooking() {
  const p = await makeProvider();
  const s = await makeService(p, { price: 300000 });
  const [slot] = await slotsAfter(s.id, 30);
  const { bookingId, customer } = await paidBookingAt(s.id, slot);
  await providerBookingAction(await actAs(p.ownerId), bookingId, "confirm", null);
  await asService((sql) => sql.query("update commerce.bookings set slot = tstzrange(now() - interval '2 days', now() - interval '2 days' + interval '1 hour') where id = $1", [bookingId]));
  await providerBookingAction(await actAs(p.ownerId), bookingId, "complete", null);
  return { p, s, bookingId, customer };
}

describe("rescheduling", () => {
  it("moves a paid booking only when the other side agrees, keeping the payment", async () => {
    const p = await makeProvider();
    const s = await makeService(p, { price: 250000 });
    const [first, , third] = await slotsAfter(s.id, 30);
    const { bookingId, customer } = await paidBookingAt(s.id, first);
    const outsider = await makeUser();
    await expect(requestReschedule(await actAs(outsider.id), bookingId, third.toISOString(), "I'd like a later time")).rejects.toThrow(/not found/i);
    await expect(requestReschedule(await actAs(customer), bookingId, new Date(first.getTime() + 13 * 60e3).toISOString(), "Odd time please")).rejects.toThrow(/isn't available/);

    const req = await requestReschedule(await actAs(customer), bookingId, third.toISOString(), "Work meeting moved");
    await expect(requestReschedule(await actAs(customer), bookingId, third.toISOString(), "Asking twice")).rejects.toThrow(/already waiting/);
    await expect(answerReschedule(await actAs(customer), req, "accept", null)).rejects.toThrow(/other side/);
    await answerReschedule(await actAs(p.ownerId), req, "accept", null);
    const after = (await bookingRow(bookingId))!;
    expect(after.starts.getTime()).toBe(third.getTime());
    expect(after).toMatchObject({ status: "confirmed", reschedule_count: 1 });
    expect(await asService((sql) => one(sql, "select payment_status from commerce.bookings where id = $1", [bookingId]))).toEqual({ payment_status: "paid" });
    // The original time is free again.
    expect((await slotsAfter(s.id, 30)).some((d) => d.getTime() === first.getTime())).toBe(true);
  });

  it("refuses a move into a time someone else just took, and lapses unanswered requests", async () => {
    const p = await makeProvider();
    const s = await makeService(p);
    const [a, b, c] = await slotsAfter(s.id, 30);
    const { bookingId } = await paidBookingAt(s.id, a);
    const req = await requestReschedule(await actAs(p.ownerId), bookingId, b.toISOString(), "Clinic closed that morning");
    await paidBookingAt(s.id, b); // another customer books the proposed time first
    const { customer_id } = (await asService((sql) => one<{ customer_id: string }>(sql, "select customer_id from commerce.bookings where id = $1", [bookingId])))!;
    await expect(answerReschedule(await actAs(customer_id), req, "accept", null)).rejects.toThrow(/just been taken/);
    expect((await bookingRow(bookingId))!.starts.getTime()).toBe(a.getTime());

    const req2 = await requestReschedule(await actAs(p.ownerId), bookingId, c.toISOString(), "Proposing another time");
    expect(await lapseReschedules(new Date(Date.now() + 49 * 3600e3))).toBeGreaterThanOrEqual(1);
    expect(await asService((sql) => one(sql, "select status from commerce.booking_reschedules where id = $1", [req2]))).toEqual({ status: "lapsed" });
  });

  it("closes changes near the appointment and caps how often a booking moves", async () => {
    const p = await makeProvider();
    const s = await makeService(p);
    const [a, b] = await slotsAfter(s.id, 30);
    const { bookingId, customer } = await paidBookingAt(s.id, a);
    await setting("bookings.reschedule_min_hours", 168);
    await expect(requestReschedule(await actAs(customer), bookingId, b.toISOString(), "Need another day")).rejects.toThrow(/at least 168 hours/);
    await setting("bookings.reschedule_min_hours", 24);
    await setting("bookings.reschedule_max", 0);
    await expect(requestReschedule(await actAs(customer), bookingId, b.toISOString(), "Need another day")).rejects.toThrow(/already been moved/);
    await setting("bookings.reschedule_max", 2);
  });
});

describe("service reviews", () => {
  it("accepts one review per completed booking from its customer and keeps averages to published reviews", async () => {
    const p = await makeProvider();
    const s = await makeService(p);
    const [slot] = await slotsAfter(s.id, 30);
    const pending = await paidBookingAt(s.id, slot);
    await expect(reviewBooking(await actAs(pending.customer), pending.bookingId, form({ rating: "5" }))).rejects.toThrow(/marked it completed/);

    const done = await completedBooking();
    await expect(reviewBooking(await actAs((await makeUser()).id), done.bookingId, form({ rating: "5" }))).rejects.toThrow(/not found/i);
    await expect(reviewBooking(await actAs(done.customer), done.bookingId, form({ rating: "6" }))).rejects.toThrow(/highlighted|1 to 5/);
    await expect(reviewBooking(await actAs(done.customer), done.bookingId, form({ rating: "5", body: "Call me on 0712 345 678 for more" }))).rejects.toThrow(/phone numbers/);
    const id = await reviewBooking(await actAs(done.customer), done.bookingId, form({ rating: "4", body: "Clear explanations and good exercises." }));
    await expect(reviewBooking(await actAs(done.customer), done.bookingId, form({ rating: "5" }))).rejects.toThrow(/already reviewed/);
    expect(await asService((sql) => one(sql, "select rating_avg::text, rating_count from providers where id = $1", [done.p.id]))).toEqual({ rating_avg: "4.00", rating_count: 1 });
    expect((await providerReviews(done.p.id)).reviews.map((r) => r.id)).toEqual([id]);

    // Three reports hide it and drop it from the average; a moderator can restore it.
    for (let i = 0; i < 3; i++) await reportReview(await actAs((await makeUser()).id), id, "false", null);
    await expect(reportReview(await actAs(done.customer), id, "spam", null)).rejects.toThrow(/own review/);
    expect(await asService((sql) => one(sql, "select status from reviews where id = $1", [id]))).toEqual({ status: "hidden" });
    expect(await asService((sql) => one(sql, "select rating_count from providers where id = $1", [done.p.id]))).toEqual({ rating_count: 0 });
    await actAs(done.customer);
    await expect(moderateReview(id, "publish", null)).rejects.toThrow(/access/i);
    await actAs(superId);
    await moderateReview(id, "publish", null);
    expect(await asService((sql) => one(sql, "select count(*)::int n from review_reports where review_id = $1 and status = 'dismissed'", [id]))).toEqual({ n: 3 });
    expect(await asService((sql) => one(sql, "select rating_count from providers where id = $1", [done.p.id]))).toEqual({ rating_count: 1 });
  });

  it("holds reviews for moderation when set, and closes the review window", async () => {
    await setting("reviews.moderation", "pre");
    const a = await completedBooking();
    const id = await reviewBooking(await actAs(a.customer), a.bookingId, form({ rating: "2", body: "Arrived late." }));
    expect(await asService((sql) => one(sql, "select status from reviews where id = $1", [id]))).toEqual({ status: "pending" });
    expect((await providerReviews(a.p.id)).count).toBe(0);
    await setting("reviews.moderation", "post");

    const b = await completedBooking();
    await asService((sql) => sql.query("update commerce.bookings set slot = tstzrange(now() - interval '200 days', now() - interval '200 days' + interval '1 hour') where id = $1", [b.bookingId]));
    await expect(reviewBooking(await actAs(b.customer), b.bookingId, form({ rating: "5" }))).rejects.toThrow(/close 90 days/);
  });
});

describe("product reviews", () => {
  it("accepts one review per delivered line from the buyer and updates the product average", async () => {
    const v = await makeVendor();
    const product = await makeProduct(v, { price: 90000, stock: 5 });
    const customer = await makeUser();
    await addToCart(customer.id, product.variantId, 1);
    const { orderId } = await placeOrder(await actAs(customer.id), form({ recipient: "Amina Otieno", phone: "0722000111", line1: "Ngong Road", line2: "", city: "Nairobi", region: "Nairobi" }));
    const intent = (await asService((sql) => one<{ reference: string; amount_minor: number }>(sql, "select reference, amount_minor from commerce.payment_intents where purpose_id = $1", [orderId])))!;
    pay.succeed(intent.reference, Number(intent.amount_minor));
    await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
    const { item, vo } = (await asService((sql) => one<{ item: string; vo: string }>(sql, "select id item, vendor_order_id vo from commerce.order_items where order_id = $1", [orderId])))!;

    await expect(reviewOrderItem(await actAs(customer.id), item, form({ rating: "5" }))).rejects.toThrow(/delivered/);
    await advanceVendorOrder(await actAs(v.ownerId), vo, "processing");
    await advanceVendorOrder(await actAs(v.ownerId), vo, "shipped");
    await confirmDelivery(await actAs(customer.id), vo);
    await expect(reviewOrderItem(await actAs((await makeUser()).id), item, form({ rating: "5" }))).rejects.toThrow(/not found/);
    await reviewOrderItem(await actAs(customer.id), item, form({ rating: "3", body: "Sturdy but heavier than expected." }));
    await expect(reviewOrderItem(await actAs(customer.id), item, form({ rating: "4" }))).rejects.toThrow(/already reviewed/);
    expect(await asService((sql) => one(sql, "select rating_avg::text, rating_count from products where id = $1", [product.id]))).toEqual({ rating_avg: "3.00", rating_count: 1 });
  });
});

describe("verification lifecycle", () => {
  it("revokes a licence with a reason and suspends the provider", async () => {
    const p = await makeProvider();
    const lic = (await asService((sql) => one<{ id: string }>(sql, "select id from licences where provider_id = $1", [p.id])))!.id;
    await actAs(p.ownerId);
    await expect(revokeLicence(lic, "Struck off the register")).rejects.toThrow(/access/i);
    await actAs(superId);
    await expect(revokeLicence(lic, "short")).rejects.toThrow(/why/);
    await revokeLicence(lic, "Regulator confirms the registration was withdrawn.");
    expect(await asService((sql) => one(sql, "select l.status licence, p.verification_status provider from licences l join providers p on p.id = l.provider_id where l.id = $1", [lic])))
      .toEqual({ licence: "revoked", provider: "suspended" });
    expect(await asService((sql) => one(sql, "select count(*)::int n from verification_records where subject_id = $1 and to_status = 'revoked'", [lic]))).toEqual({ n: 1 });
  });

  it("reminds vendors before documents expire and flags expired ones for review without suspending", async () => {
    const v = await makeVendor();
    const file = (await asService((sql) => one<{ id: string }>(sql,
      "insert into files (bucket, storage_key, purpose, mime, size_bytes, sha256, encrypted) values ('private', $1, 'vendor_document', 'application/pdf', 10, 'x', true) returning id", [`test/${uniq()}`])))!.id;
    await asService((sql) => sql.query("insert into vendor_documents (vendor_id, kind, file_id, expires_on) values ($1, 'tax', $2, current_date + 7), ($1, 'identity', $2, current_date - 1)", [v.id, file]));
    const r = await runVendorDocumentExpiry();
    expect(r.reminded).toBeGreaterThanOrEqual(1);
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect(await asService((sql) => one(sql, "select status, documents_expired_at is not null flagged from vendors where id = $1", [v.id]))).toEqual({ status: "approved", flagged: true });
    expect((await runVendorDocumentExpiry()).reminded).toBe(0); // once per day
  });

  it("checks the KRA PIN format for Kenyan vendors", async () => {
    const viewer = await actAs((await makeUser()).id);
    const app = (taxPin: string) => form({
      sellerType: "individual", legalName: "Jane Wanjiku", tradingName: `Jane Mobility ${uniq()}`, email: "jane@example.test", phone: "0712345678",
      country: "KE", city: "Nairobi", area: "", street: "", description: "Supplier of walking aids and orthotic braces for adults and children in Nairobi.",
      registrationNumber: "", taxPin, doc_identity: pdfFile(),
    });
    await expect(submitVendorApplication(viewer, app("12345"))).rejects.toMatchObject({ fieldErrors: { taxPin: expect.stringMatching(/A123456789B/) } });
    const id = await submitVendorApplication(viewer, app("a 123456789 b"));
    expect(await asService((sql) => one(sql, "select tax_pin from vendors where id = $1", [id]))).toEqual({ tax_pin: "A123456789B" });
  });
});
