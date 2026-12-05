import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, one } from "@/server/db";
import { buildPayouts, approvePayout, savePayoutAccount } from "@/server/orders/payouts";
import { reviewRefund } from "@/server/orders/refunds";
import { applyResult } from "@/server/payments/intents";
import { handleWebhook } from "@/server/payments/webhook";
import { availableSlots, cancelBooking, slotsForService, expireHolds, holdBooking, providerBookingAction } from "@/server/providers/bookings";
import { confirmLicenceRule, decideLicence, decideProvider, runLicenceExpiry, submitProviderApplication, submitRenewal } from "@/server/providers/onboarding";
import { moderateService, saveService } from "@/server/providers/services";
import { installFakePayments, type FakeProvider } from "../helpers/fakePayments";
import { form, pdfFile } from "../helpers/files";
import { makeProvider, makeService, makeUser } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let pay: FakeProvider;
let adminId: string;
beforeAll(async () => {
  pay = installFakePayments();
  adminId = (await makeUser({ role: "super_admin" })).id;
});

const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const sign = (raw: string) => createHmac("sha512", process.env.PAYSTACK_SECRET_KEY!).update(raw).digest("hex");
const visibleTo = (viewerId: string | null, serviceId: string) => asUser(viewerId, (sql) => one(sql, "select id from services where id = $1", [serviceId])).then(Boolean);
const professionId = (slug: string) => asService((sql) => one<{ id: string }>(sql, "select id from professions where slug = $1", [slug])).then((r) => r!.id);

async function firstSlot(serviceId: string, skip = 0) {
  return (await asService((sql) => availableSlots(sql, serviceId, new Date(), 7)))[skip];
}

async function paidBooking(serviceId: string, customerId?: string, skip = 0) {
  const customer = customerId ?? (await makeUser()).id;
  const viewer = await actAs(customer);
  const slot = await firstSlot(serviceId, skip);
  const { bookingId } = await holdBooking(viewer, serviceId, slot.toISOString(), "in_person", null);
  const intent = (await asService((sql) => one<{ reference: string; amount_minor: number }>(sql, "select reference, amount_minor from commerce.payment_intents where purpose_id = $1 and status in ('created', 'pending')", [bookingId])))!;
  pay.succeed(intent.reference, intent.amount_minor);
  await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
  return { bookingId, customer, slot, viewer };
}

describe("provider verification", () => {
  const application = (professionId: string, extra: Record<string, string | File> = {}) => form({
    kind: "individual", displayName: "Grace Njeri Physio", legalName: "Grace Njeri", professionId, email: "grace@example.test", phone: "0712000999",
    country: "KE", city: "Nairobi", bio: "Registered physiotherapist with eight years of musculoskeletal and neuro rehabilitation experience.", ...extra,
  });

  it("never treats an uploaded licence as verified; needs a confirmed rule, a source and evidence", async () => {
    const physio = await professionId("physiotherapist");
    await asService((sql) => sql.query("update licence_rules set needs_review = true where profession_id = $1", [physio]));
    const owner = await makeUser();
    await expect(submitProviderApplication(await actAs(owner.id), application(physio))).rejects.toMatchObject({ fieldErrors: { regulatorName: expect.any(String) } });
    await expect(submitProviderApplication(await actAs(owner.id), application(physio, { regulatorName: "Physiotherapy Council of Kenya", licenceNumber: "PCK/1234", issuedOn: day(-400), expiresOn: day(-1), licenceDocument: pdfFile() })))
      .rejects.toThrow(/already expired/);
    const providerId = await submitProviderApplication(await actAs(owner.id), application(physio, { regulatorName: "Physiotherapy Council of Kenya", licenceNumber: "PCK/1234", issuedOn: day(-100), expiresOn: day(265), licenceDocument: pdfFile() }));
    const licenceId = (await asService((sql) => one<{ id: string; status: string }>(sql, "select id, status from licences where provider_id = $1", [providerId])))!;
    expect(licenceId.status).toBe("submitted");

    await actAs(owner.id);
    await expect(decideLicence(licenceId.id, "verify", form({ source: "x", evidence: "y" }))).rejects.toThrow(/access/i);
    await actAs(adminId);
    await expect(decideProvider(providerId, "verify", null)).rejects.toThrow(/licence rule/);
    await expect(decideLicence(licenceId.id, "verify", form({ source: "PCK online register", evidence: "Active, matches name and number" }))).rejects.toThrow(/licence rule/);
    await confirmLicenceRule(physio, "KE", form({ licenceRequired: "on", regulatorName: "Physiotherapy Council of Kenya", renewalMonths: "12" }));
    await expect(decideProvider(providerId, "verify", null)).rejects.toThrow(/Verify a current licence/);
    await expect(decideLicence(licenceId.id, "verify", form({ source: "", evidence: "" }))).rejects.toMatchObject({ fieldErrors: { source: expect.any(String) } });
    await decideLicence(licenceId.id, "verify", form({ source: "PCK online register", evidence: "Active, matches name and number" }));
    await decideProvider(providerId, "verify", null);
    expect(await asService((sql) => one(sql, "select verification_status from providers where id = $1", [providerId]))).toEqual({ verification_status: "verified" });
    const records = await asService((sql) => sql.query<{ to_status: string; admin_id: string | null }>("select to_status, admin_id from verification_records where subject_id = any($1::uuid[]) order by id", [[providerId, licenceId.id]]));
    expect(records.map((r) => r.to_status)).toEqual(["submitted", "pending_verification", "verified", "verified"]);
  });

  it("hides regulated services when a licence expires and restores them after a verified renewal", async () => {
    const p = await makeProvider({ licenceExpires: day(5) });
    const s = await makeService(p);
    expect(await visibleTo(null, s.id)).toBe(true);
    await asService((sql) => sql.query("update licences set expires_on = current_date - 1 where provider_id = $1", [p.id]));
    expect(await visibleTo(null, s.id)).toBe(false); // hidden immediately by the visibility rule, before any job runs
    await runLicenceExpiry();
    expect(await asService((sql) => one(sql, "select verification_status from providers where id = $1", [p.id]))).toEqual({ verification_status: "licence_expired" });
    expect(await asService((sql) => one(sql, "select status from licences where provider_id = $1", [p.id]))).toEqual({ status: "expired" });
    await submitRenewal(await actAs(p.ownerId), p.id, form({ regulatorName: "Test regulator", licenceNumber: "REG-NEW", issuedOn: day(-1), expiresOn: day(364), licenceDocument: pdfFile() }));
    expect(await asService((sql) => one(sql, "select verification_status from providers where id = $1", [p.id]))).toEqual({ verification_status: "renewal_pending" });
    expect(await visibleTo(null, s.id)).toBe(false); // still hidden: uploaded isn't verified
    const renewal = (await asService((sql) => one<{ id: string }>(sql, "select id from licences where provider_id = $1 and status = 'submitted'", [p.id])))!.id;
    await actAs(adminId);
    await decideLicence(renewal, "verify", form({ source: "Regulator register", evidence: "Renewed through next year" }));
    expect(await visibleTo(null, s.id)).toBe(true);
    expect(await asService((sql) => one(sql, "select verification_status from providers where id = $1", [p.id]))).toEqual({ verification_status: "verified" });
  });

  it("moderates services, checks the category matches the profession, and marks regulated ones", async () => {
    const p = await makeProvider();
    const cat = (slug: string) => asService((sql) => one<{ id: string }>(sql, "select id from service_categories where slug = $1", [slug])).then((r) => r!.id);
    const base = { name: "Sports injury assessment", description: "Assessment of sports injuries with a written treatment plan and exercises.", priceMode: "fixed", price: "3500", durationMinutes: "60", cancellationPolicy: "Free cancellation up to 24 hours ahead.", city: "Nairobi", deliveryModes: "in_person" };
    await expect(saveService(await actAs(p.ownerId), p.id, null, form({ ...base, categoryId: await cat("website-development") }))).rejects.toThrow(/different profession/);
    const id = await saveService(await actAs(p.ownerId), p.id, null, form({ ...base, categoryId: await cat("physiotherapy") }));
    expect(await asService((sql) => one(sql, "select regulated, approval_status from services where id = $1", [id]))).toEqual({ regulated: true, approval_status: "pending" });
    expect(await visibleTo(null, id)).toBe(false);
    const other = await makeProvider();
    await expect(saveService(await actAs(other.ownerId), p.id, id, form({ ...base, categoryId: await cat("physiotherapy") }))).rejects.toThrow(/access/i);
    await actAs(adminId);
    await moderateService(id, "approve", null);
    expect(await visibleTo(null, id)).toBe(true);
  });
});

describe("bookings", () => {
  it("lists slots for visible services to anyone and none for hidden ones (no nested transactions)", async () => {
    const prov = await makeProvider();
    const live = await makeService(prov);
    const pending = await makeService(prov, { approved: false });
    expect((await slotsForService(null, live.id)).length).toBeGreaterThan(0);
    expect(await slotsForService(null, pending.id)).toEqual([]);
  });

  it("offers only open slots inside opening hours and never double-books", async () => {
    const p = await makeProvider();
    const s = await makeService(p, { duration: 60 });
    const slots = await asService((sql) => availableSlots(sql, s.id, new Date(), 3));
    expect(slots.length).toBeGreaterThan(0);
    for (const d of slots) {
      const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Nairobi" }).format(d));
      expect(h).toBeGreaterThanOrEqual(8);
      expect(h).toBeLessThan(17);
      expect(d.getTime()).toBeGreaterThan(Date.now() + 119 * 60e3);
    }
    const slot = slots[0].toISOString();
    const a = await makeUser();
    const b = await makeUser();
    await holdBooking(await actAs(a.id), s.id, slot, "in_person", null);
    await expect(holdBooking(await actAs(b.id), s.id, slot, "in_person", null)).rejects.toThrow(/isn't available/);
    // Straight to the database: the exclusion constraint refuses an overlap even if the app check were skipped.
    await expect(asService((sql) => sql.query(
      "insert into commerce.bookings (customer_id, provider_id, service_id, slot, delivery_mode, price_minor, currency) values ($1, $2, $3, tstzrange($4::timestamptz + interval '30 minutes', $4::timestamptz + interval '90 minutes'), 'in_person', 1, 'KES')",
      [b.id, p.id, s.id, slot]))).rejects.toMatchObject({ code: "23P01" });
    // The same slot on another service of the same provider is taken too.
    const s2 = await makeService(p, { duration: 30 });
    expect((await asService((sql) => availableSlots(sql, s2.id, new Date(), 3))).some((d) => d.toISOString() === slot)).toBe(false);
    await expect(holdBooking(await actAs(p.ownerId), s.id, slots[1].toISOString(), "in_person", null)).rejects.toThrow(/own service/);
  });

  it("releases unpaid holds, and refuses bookings when the licence has lapsed", async () => {
    const p = await makeProvider();
    const s = await makeService(p);
    const slot = (await firstSlot(s.id)).toISOString();
    await holdBooking(await actAs((await makeUser()).id), s.id, slot, "in_person", null);
    expect((await firstSlot(s.id)).toISOString()).not.toBe(slot);
    await expireHolds(new Date(Date.now() + 60 * 60e3));
    expect((await firstSlot(s.id)).toISOString()).toBe(slot);
    await asService((sql) => sql.query("update licences set expires_on = current_date - 1 where provider_id = $1", [p.id]));
    await expect(holdBooking(await actAs((await makeUser()).id), s.id, slot, "in_person", null)).rejects.toThrow(/isn't available/);
  });

  it("pays, confirms, completes and pays the provider out after the hold; ledger balances", async () => {
    const p = await makeProvider();
    const s = await makeService(p, { price: 400000 });
    const { bookingId, customer } = await paidBooking(s.id);
    expect(await asService((sql) => one(sql, "select status, payment_status from commerce.bookings where id = $1", [bookingId]))).toEqual({ status: "pending_confirmation", payment_status: "paid" });
    const other = await makeProvider();
    await expect(providerBookingAction(await actAs(other.ownerId), bookingId, "confirm", null)).rejects.toThrow(/access/i);
    await expect(asUser(other.ownerId, (sql) => one(sql, "select id from commerce.bookings where id = $1", [bookingId]))).resolves.toBeNull();
    await expect(asUser(customer, (sql) => one(sql, "select id from commerce.bookings where id = $1", [bookingId]))).resolves.toEqual({ id: bookingId });
    const owner = await actAs(p.ownerId);
    await providerBookingAction(owner, bookingId, "confirm", null);
    await expect(providerBookingAction(owner, bookingId, "complete", null)).rejects.toThrow(/after the appointment starts/);
    await asService((sql) => sql.query("update commerce.bookings set slot = tstzrange(now() - interval '5 days', now() - interval '5 days' + interval '1 hour') where id = $1", [bookingId]));
    await providerBookingAction(owner, bookingId, "complete", null);
    await buildPayouts(new Date(), { force: true });
    const payout = (await asService((sql) => one<{ id: string; amount_minor: number }>(sql, "select p.id, p.amount_minor from commerce.payouts p join commerce.bookings b on b.payout_id = p.id where b.id = $1", [bookingId])))!;
    expect(payout.amount_minor).toBe(400000); // provider commission is 0 until BMTech enables it
    await savePayoutAccount(owner, p.id, form({ method: "mpesa", accountName: "Provider Owner", number: "0799888777" }), "provider");
    await actAs(adminId);
    await approvePayout(payout.id);
    const raw = JSON.stringify({ event: "transfer.success", data: { id: 9001, reference: payout.id, status: "success" } });
    expect(await handleWebhook(raw, new Headers({ "x-paystack-signature": sign(raw) }))).toEqual({ status: 200, outcome: "payout:paid" });
    const owed = await asService((sql) => one<{ n: number }>(sql, "select coalesce(sum(amount_minor), 0)::bigint n from commerce.ledger_entries where account = 'provider_payable' and provider_id = $1", [p.id]));
    expect(Number(owed!.n)).toBe(0);
  });

  it("refunds early cancellations automatically and sends late ones to finance", async () => {
    const p = await makeProvider();
    const s = await makeService(p, { price: 250000 });
    // Early: move the booking 3 days out so it's beyond the 24-hour window.
    const early = await paidBooking(s.id);
    await asService((sql) => sql.query("update commerce.bookings set slot = tstzrange(now() + interval '3 days', now() + interval '3 days 1 hour') where id = $1", [early.bookingId]));
    expect(await cancelBooking(early.viewer, early.bookingId, "Travelling")).toBe("refund_started");
    expect(await asService((sql) => one(sql, "select status from commerce.refunds where booking_id = $1", [early.bookingId]))).toEqual({ status: "approved" });
    // Late: within 24 hours.
    const late = await paidBooking(s.id, undefined, 3);
    await asService((sql) => sql.query("update commerce.bookings set slot = tstzrange(now() + interval '5 hours', now() + interval '6 hours') where id = $1", [late.bookingId]));
    expect(await cancelBooking(late.viewer, late.bookingId, "Unwell")).toBe("refund_requested");
    const refundId = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.refunds where booking_id = $1", [late.bookingId])))!.id;
    await actAs(adminId);
    await reviewRefund(refundId, "approve", null);
    const intentRef = (await asService((sql) => one<{ reference: string }>(sql, "select reference from commerce.payment_intents where purpose_id = $1 and status = 'succeeded'", [late.bookingId])))!.reference;
    const raw = JSON.stringify({ event: "refund.processed", data: { id: 9101, transaction_reference: intentRef, status: "processed" } });
    expect(await handleWebhook(raw, new Headers({ "x-paystack-signature": sign(raw) }))).toEqual({ status: 200, outcome: "refund:completed" });
    expect(await asService((sql) => one(sql, "select status, payment_status from commerce.bookings where id = $1", [late.bookingId]))).toEqual({ status: "refunded", payment_status: "refunded" });
    const ledger = await asService((sql) => one<{ n: number }>(sql, "select coalesce(sum(amount_minor), 0)::bigint n from commerce.ledger_entries where ref_id in ($1, $2)", [late.bookingId, refundId]));
    expect(Number(ledger!.n)).toBe(0);
  });
});
