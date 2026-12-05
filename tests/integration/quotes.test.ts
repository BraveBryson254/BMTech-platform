import { beforeAll, describe, expect, it } from "vitest";
import { asService, one } from "@/server/db";
import { openPrivateFile } from "@/server/files";
import { applyResult } from "@/server/payments/intents";
import { acceptQuote, createQuoteRequest, declineRequest, postMessage, readMeasurements, runQuoteMaintenance, sendQuote } from "@/server/quotes/quotes";
import { customerQuoteGroup, vendorQuoteRequest } from "@/server/quotes/queries";
import { installFakePayments, type FakeProvider } from "../helpers/fakePayments";
import { form, pdfFile } from "../helpers/files";
import { categoryId, makeUser, makeVendor } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let pay: FakeProvider;
beforeAll(() => { pay = installFakePayments(); });

const address = { recipient: "Peter Kamau", phone: "0733444555", line1: "Moi Avenue", line2: "", city: "Mombasa", region: "" };
const reqId = (groupId: string, vendorId: string) =>
  asService((sql) => one<{ id: string }>(sql, "select id from commerce.quote_requests where group_id = $1 and vendor_id = $2", [groupId, vendorId])).then((r) => r!.id);

async function request(customerId: string, vendorIds: string[], extra: Record<string, string | File> = {}) {
  const cat = await asService((sql) => categoryId(sql, "prosthetics"));
  return createQuoteRequest(await actAs(customerId), form({
    title: "Below-knee prosthesis", requirements: "Replacement socket and foot for daily walking, moderate activity.", preferredContact: "phone",
    categoryId: cat, vendorIds, ...extra,
  }));
}

describe("quotations", () => {
  it("requires consent for health data, encrypts it, and limits it to chosen, active vendors", async () => {
    const [a, b, outsider] = [await makeVendor(), await makeVendor(), await makeVendor()];
    const customer = await makeUser();
    await expect(request(customer.id, [a.id], { heightCm: "172" })).rejects.toMatchObject({ fieldErrors: { healthConsent: expect.any(String) } });
    await expect(request(customer.id, [a.id, b.id, outsider.id, (await makeVendor()).id])).rejects.toThrow(/up to 3/i);
    await expect(request(customer.id, [(await makeVendor({ subscription: "lapsed" })).id])).rejects.toThrow(/can't take requests/);

    const groupId = await request(customer.id, [a.id, b.id], { side: "left", heightCm: "172", weightKg: "70", measurements: "Residual limb 18 cm", healthConsent: "on", documents: pdfFile("prescription.pdf") });
    const stored = await asService((sql) => one<{ data_encrypted: Buffer }>(sql, "select data_encrypted from clinical.quote_measurements where group_id = $1", [groupId]));
    expect(Buffer.from(stored!.data_encrypted).toString("utf8")).not.toContain("Residual");
    const doc = (await asService((sql) => one<{ file_id: string }>(sql, "select file_id from clinical.documents where group_id = $1", [groupId])))!;

    const ra = await reqId(groupId, a.id);
    const rb = await reqId(groupId, b.id);
    expect(await readMeasurements(await actAs(a.ownerId), ra)).toMatchObject({ side: "left", heightCm: 172, notes: "Residual limb 18 cm" });
    expect(await readMeasurements(await actAs(outsider.ownerId), ra)).toBeNull();
    expect(await vendorQuoteRequest(await actAs(outsider.ownerId), outsider.id, ra)).toBeNull();
    expect(await openPrivateFile(await actAs(a.ownerId), doc.file_id)).not.toBeNull();
    expect(await openPrivateFile(await actAs(outsider.ownerId), doc.file_id)).toBeNull();
    expect(await openPrivateFile(await actAs((await makeUser({ role: "super_admin" })).id), doc.file_id)).toBeNull(); // staff don't get health files
    // Declining removes access.
    await declineRequest(await actAs(b.ownerId), rb, "We don't fit prosthetics");
    expect(await openPrivateFile(await actAs(b.ownerId), doc.file_id)).toBeNull();
    expect(await readMeasurements(await actAs(b.ownerId), rb)).toBeNull();
    const log = await asService((sql) => sql.query<{ action: string }>("select action from clinical.access_log where group_id = $1", [groupId]));
    expect(log.filter((l) => l.action === "view_measurements").length).toBe(1);
    expect(log.filter((l) => l.action === "download_document").length).toBe(1);
  });

  it("compares revisions, accepts one, and releases the others only after payment", async () => {
    const [a, b] = [await makeVendor(), await makeVendor()];
    const customer = await makeUser();
    const groupId = await request(customer.id, [a.id, b.id]);
    const ra = await reqId(groupId, a.id);
    const rb = await reqId(groupId, b.id);
    await expect(sendQuote(await actAs(b.ownerId), ra, form({ amount: "1000", validDays: "7", leadTimeDays: "3", notes: "Trying to quote on someone else's request" }))).rejects.toThrow(/access/i);
    await sendQuote(await actAs(a.ownerId), ra, form({ amount: "85000", delivery: "1500", validDays: "14", leadTimeDays: "10", notes: "Socket, pylon and SACH foot, two fittings." }));
    await sendQuote(await actAs(a.ownerId), ra, form({ amount: "80000", delivery: "1500", validDays: "14", leadTimeDays: "10", notes: "Revised: includes one follow-up visit." }));
    await postMessage(await actAs(b.ownerId), rb, "What is your activity level?", true);
    await postMessage(await actAs(customer.id), rb, "Walking about 3 km a day.");
    await sendQuote(await actAs(b.ownerId), rb, form({ amount: "95000", validDays: "14", leadTimeDays: "14", notes: "Carbon foot, three fittings, six-month review." }));

    const view = (await customerQuoteGroup(await actAs(customer.id), groupId))!;
    const quotesA = view.requests.find((r) => r.vendor_id === a.id)!.quotes;
    expect(quotesA.map((q) => [q.version, q.status])).toEqual([[2, "active"], [1, "superseded"]]);
    expect(await customerQuoteGroup(await actAs((await makeUser()).id), groupId)).toBeNull();

    const active = quotesA[0];
    await expect(acceptQuote(await actAs((await makeUser()).id), active.id, form(address))).rejects.toThrow(/not found/i);
    await acceptQuote(await actAs(customer.id), active.id, form(address));
    await acceptQuote(await actAs(customer.id), active.id, form(address)); // retry reuses the same order
    const orders = await asService((sql) => sql.query<{ id: string; total_minor: number; status: string }>("select id, total_minor, status from commerce.orders where quote_id = $1", [active.id]));
    expect(orders).toHaveLength(1);
    expect(orders[0].total_minor).toBe(8150000); // KES 81,500.00 in cents
    // Not paid yet: B is still in the running.
    expect(await asService((sql) => one(sql, "select status from commerce.quote_requests where id = $1", [rb]))).toEqual({ status: "quoted" });

    const intent = (await asService((sql) => one<{ reference: string }>(sql, "select reference from commerce.payment_intents where purpose_id = $1 and status in ('created', 'pending')", [orders[0].id])))!;
    pay.succeed(intent.reference, 8150000);
    await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
    const after = await asService((sql) => sql.query<{ vendor_id: string; status: string }>("select vendor_id, status from commerce.quote_requests where group_id = $1", [groupId]));
    expect(Object.fromEntries(after.map((r) => [r.vendor_id, r.status]))).toEqual({ [a.id]: "accepted", [b.id]: "rejected" });
    expect(await asService((sql) => one(sql, "select status from commerce.quote_groups where id = $1", [groupId]))).toEqual({ status: "accepted" });
    expect(await asService((sql) => one(sql, "select fulfilment_status, vendor_net_minor from commerce.vendor_orders where order_id = $1", [orders[0].id]))).toEqual({ fulfilment_status: "pending", vendor_net_minor: 8150000 });
  });

  it("expires stale quotes and purges health data after retention", async () => {
    const a = await makeVendor();
    const customer = await makeUser();
    const groupId = await request(customer.id, [a.id], { heightCm: "160", healthConsent: "on", documents: pdfFile() });
    const ra = await reqId(groupId, a.id);
    await sendQuote(await actAs(a.ownerId), ra, form({ amount: "5000", validDays: "1", leadTimeDays: "1", notes: "Quick adjustment and fitting." }));
    const r = await runQuoteMaintenance(new Date(Date.now() + 200 * 864e5));
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect(await asService((sql) => one(sql, "select status from commerce.quote_requests where id = $1", [ra]))).toEqual({ status: "expired" });
    expect(await asService((sql) => one(sql, "select count(*)::int n from clinical.documents where group_id = $1", [groupId]))).toEqual({ n: 0 });
    expect(await asService((sql) => one(sql, "select count(*)::int n from clinical.quote_measurements where group_id = $1", [groupId]))).toEqual({ n: 0 });
    expect(await asService((sql) => one(sql, "select count(*)::int n from clinical.access_log where group_id = $1 and action = 'purge'", [groupId]))).toEqual({ n: 2 });
  });
});
