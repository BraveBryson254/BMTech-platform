import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asService, one } from "@/server/db";
import { searchProducts } from "@/server/catalogue/queries";
import { openPrivateFile } from "@/server/files";
import { decideVendor, submitVendorApplication } from "@/server/vendors/onboarding";
import { addProductImage, moderateProduct, saveProduct, setPublished, submitForApproval } from "@/server/vendors/products";
import { runSubscriptionCycle, startSubscriptionPayment } from "@/server/subscriptions";
import { handleWebhook } from "@/server/payments/webhook";
import { applyResult } from "@/server/payments/intents";
import { installFakePayments, type FakeProvider } from "../helpers/fakePayments";
import { form, pdfFile, pngFile } from "../helpers/files";
import { categoryId, makeUser, uniq } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let pay: FakeProvider;
let reviewerId: string;
beforeAll(async () => {
  pay = installFakePayments();
  reviewerId = (await makeUser({ role: "super_admin" })).id;
  await asService((sql) => sql.query("insert into fx_rates (base, quote, rate) values ('USD', 'KES', 129.5) on conflict (base, quote) do update set rate = excluded.rate"));
});

const application = (overrides: Record<string, string | File> = {}) =>
  form({
    sellerType: "individual", legalName: "Jane Wanjiku", tradingName: `Jane Mobility ${uniq()}`, email: "jane@example.test", phone: "0712345678",
    country: "KE", city: "Nairobi", area: "Westlands", street: "", description: "Supplier of walking aids and orthotic braces for adults and children in Nairobi.",
    registrationNumber: "", taxPin: "", doc_identity: pdfFile(), ...overrides,
  });

async function subscriptionOf(vendorId: string) {
  return asService((sql) => one<{ status: string; current_period_end: Date | null; grace_until: Date | null; can_sell: boolean }>(
    sql, "select s.status, s.current_period_end, s.grace_until, app.vendor_can_sell($1) can_sell from commerce.subscriptions s where s.vendor_id = $1", [vendorId]));
}

async function lastIntent(purposeId?: string) {
  return asService((sql) => one<{ reference: string; amount_minor: number; currency: string; status: string }>(
    sql, `select reference, amount_minor, currency, status from commerce.payment_intents where ($1::uuid is null or purpose_id = $1) order by created_at desc limit 1`, [purposeId ?? null]));
}

/** Applies, gets approved, pays the first subscription. Returns ids and the owner viewer. */
async function onboardVendor() {
  const owner = await makeUser();
  let viewer = await actAs(owner.id);
  const vendorId = await submitVendorApplication(viewer, application());
  await actAs(reviewerId);
  await decideVendor(vendorId, "approve", null);
  viewer = await actAs(owner.id);
  await startSubscriptionPayment(viewer, { kind: "vendor", id: vendorId }, "prompt");
  const intent = (await lastIntent())!;
  pay.succeed(intent.reference, intent.amount_minor);
  await applyResult(intent.reference, await pay.verify(intent.reference), "test");
  return { vendorId, owner, viewer };
}

describe("vendor onboarding", () => {
  it("requires documents, encrypts them, and limits who can open them", async () => {
    const owner = await makeUser();
    const viewer = await actAs(owner.id);
    await expect(submitVendorApplication(viewer, application({ doc_identity: "" as unknown as File }))).rejects.toMatchObject({ fieldErrors: { doc_identity: expect.any(String) } });
    await expect(submitVendorApplication(viewer, application({ sellerType: "business" }))).rejects.toMatchObject({ fieldErrors: { registrationNumber: expect.any(String) } });
    const vendorId = await submitVendorApplication(viewer, application());
    const doc = await asService((sql) => one<{ file_id: string; encrypted: boolean; bucket: string }>(sql,
      "select d.file_id, f.encrypted, f.bucket from vendor_documents d join files f on f.id = d.file_id where d.vendor_id = $1", [vendorId]));
    expect(doc).toMatchObject({ encrypted: true, bucket: "private" });
    // The owner (after a fresh viewer load) and a reviewer can open it; a stranger and another vendor can't.
    expect(await openPrivateFile(await actAs(owner.id), doc!.file_id)).not.toBeNull();
    expect(await openPrivateFile(await actAs(reviewerId), doc!.file_id)).not.toBeNull();
    expect(await openPrivateFile(await actAs((await makeUser()).id), doc!.file_id)).toBeNull();
    const other = await onboardVendor();
    expect(await openPrivateFile(other.viewer, doc!.file_id)).toBeNull();
    // Admins were notified; a second application is refused.
    await expect(submitVendorApplication(await actAs(owner.id), application())).rejects.toThrow(/already have/);
  });

  it("only reviewers decide, reasons are required, and transitions are enforced", async () => {
    const owner = await makeUser();
    const vendorId = await submitVendorApplication(await actAs(owner.id), application());
    await expect(decideVendor(vendorId, "approve", null)).rejects.toThrow(/access/i);
    await actAs(reviewerId);
    await expect(decideVendor(vendorId, "reject", "")).rejects.toThrow(/reason/i);
    await decideVendor(vendorId, "request_changes", "Upload a clearer ID.");
    await submitVendorApplication(await actAs(owner.id), application({ doc_identity: pdfFile("new-id.pdf") }));
    await actAs(reviewerId);
    await decideVendor(vendorId, "approve", null);
    await expect(decideVendor(vendorId, "approve", null)).rejects.toThrow(/can't be moved/);
    const sub = await subscriptionOf(vendorId);
    expect(sub).toMatchObject({ status: "pending_payment", can_sell: false });
    const events = await asService((sql) => sql.query<{ action: string }>("select action from audit.events where target_id = $1 order by id", [vendorId]));
    expect(events.map((e) => e.action)).toEqual(["vendor.applied", "vendor.request_changes", "vendor.resubmitted", "vendor.approve"]);
  });
});

describe("$10 subscription", () => {
  it("charges the USD price converted at the admin rate and activates only on verified payment", async () => {
    const owner = await makeUser();
    const vendorId = await submitVendorApplication(await actAs(owner.id), application());
    await actAs(reviewerId);
    await decideVendor(vendorId, "approve", null);
    const viewer = await actAs(owner.id);
    const url = await startSubscriptionPayment(viewer, { kind: "vendor", id: vendorId }, "card_auto");
    expect(url).toMatch(/^https:\/\/checkout\.test\//);
    const intent = (await lastIntent())!;
    expect(intent).toMatchObject({ amount_minor: 129500, currency: "KES" }); // USD 10.00 × 129.5
    // Browser return without provider confirmation changes nothing.
    await applyResult(intent.reference, await pay.verify(intent.reference), "return");
    expect((await subscriptionOf(vendorId))!.can_sell).toBe(false);
    // A "success" for the wrong amount is refused.
    pay.succeed(intent.reference, 1000);
    await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
    expect((await subscriptionOf(vendorId))!.can_sell).toBe(false);
    // Correct amount on a fresh attempt activates for one month and posts balanced ledger entries.
    await startSubscriptionPayment(viewer, { kind: "vendor", id: vendorId }, "card_auto");
    const retry = (await lastIntent())!;
    pay.succeed(retry.reference, retry.amount_minor, { feeMinor: 2000, authorization: { code: "AUTH_x", reusable: true, last4: "4081", brand: "visa" } });
    await applyResult(retry.reference, await pay.verify(retry.reference), "webhook");
    const sub = await subscriptionOf(vendorId);
    expect(sub).toMatchObject({ status: "active", can_sell: true });
    const days = (sub!.current_period_end!.getTime() - Date.now()) / 864e5;
    expect(days).toBeGreaterThan(27);
    expect(days).toBeLessThan(32);
    const ledger = await asService((sql) => sql.query<{ account: string; amount_minor: number }>(
      "select account, amount_minor from commerce.ledger_entries where ref_id = (select purpose_id from commerce.payment_intents where reference = $1) order by account", [retry.reference]));
    expect(ledger.reduce((s, l) => s + l.amount_minor, 0)).toBe(0);
    expect(ledger.find((l) => l.account === "subscription_revenue")!.amount_minor).toBe(-129500);
    // Applying the same result again is a no-op.
    expect((await applyResult(retry.reference, await pay.verify(retry.reference), "webhook")).applied).toBe(false);
  });

  it("refuses to bill when no exchange rate is set", async () => {
    const owner = await makeUser();
    const vendorId = await submitVendorApplication(await actAs(owner.id), application());
    await actAs(reviewerId);
    await decideVendor(vendorId, "approve", null);
    await asService((sql) => sql.query("delete from fx_rates where base = 'USD' and quote = 'KES'"));
    try {
      await expect(startSubscriptionPayment(await actAs(owner.id), { kind: "vendor", id: vendorId }, "prompt")).rejects.toThrow(/rate/);
    } finally {
      await asService((sql) => sql.query("insert into fx_rates (base, quote, rate) values ('USD', 'KES', 129.5)"));
    }
  });

  it("goes active → grace → suspended without deleting anything, and payment restores selling", async () => {
    const { vendorId, viewer } = await onboardVendor();
    const productId = await listApprovedProduct(viewer, vendorId);
    const end = (await subscriptionOf(vendorId))!.current_period_end!;
    // Just after the period ends: grace (still selling).
    let summary = await runSubscriptionCycle(new Date(end.getTime() + 3600e3));
    expect(summary.toGrace).toBeGreaterThanOrEqual(1);
    expect(await subscriptionOf(vendorId)).toMatchObject({ status: "grace_period" });
    // Entitlement is time-based, so use the real clock: move the dates instead of the clock.
    await asService((sql) => sql.query("update commerce.subscriptions set current_period_end = now() - interval '8 days', grace_until = now() - interval '1 day' where vendor_id = $1", [vendorId]));
    expect((await subscriptionOf(vendorId))!.can_sell).toBe(false);
    summary = await runSubscriptionCycle();
    expect(await subscriptionOf(vendorId)).toMatchObject({ status: "suspended", can_sell: false });
    const product = await asService((sql) => one<{ publication_status: string }>(sql, "select publication_status from products where id = $1", [productId]));
    expect(product?.publication_status).toBe("published"); // kept, merely hidden
    expect((await searchProducts(null, { store: undefined, q: productId.slice(0, 0) || undefined, pageSize: 100 })).items.some((i) => i.id === productId)).toBe(false);
    await expect(setPublished(viewer, productId, true)).rejects.toThrow(/subscription/);
    // Paying again restores selling from today.
    await startSubscriptionPayment(viewer, { kind: "vendor", id: vendorId }, "prompt");
    const intent = (await lastIntent())!;
    pay.succeed(intent.reference, intent.amount_minor);
    await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
    expect(await subscriptionOf(vendorId)).toMatchObject({ status: "active", can_sell: true });
    expect((await searchProducts(null, { pageSize: 100, sort: "newest" })).items.some((i) => i.id === productId)).toBe(true);
  });
});

async function listApprovedProduct(viewer: Awaited<ReturnType<typeof actAs>>, vendorId: string) {
  const cat = await asService((sql) => categoryId(sql, "walking-frames"));
  const id = await saveProduct(viewer, vendorId, null, form({
    categoryId: cat, name: `Folding walking frame ${uniq()}`, sku: `WF-${uniq()}`, shortDescription: "Lightweight aluminium frame.",
    description: "A folding aluminium walking frame with height adjustment for indoor and outdoor use.", sellingMode: "fixed", price: "6500", stock: "4",
  }));
  await expect(submitForApproval(viewer, id)).rejects.toThrow(/photo/);
  await addProductImage(viewer, id, await pngFile(), "Frame, front view");
  await submitForApproval(viewer, id);
  await expect(setPublished(viewer, id, true)).rejects.toThrow(/approved/);
  await actAs(reviewerId);
  await moderateProduct(id, "approve", null);
  await actAs(viewer.id);
  await setPublished(viewer, id, true);
  return id;
}

describe("product listing", () => {
  it("validates category attributes, requires approval, re-reviews content edits, isolates vendors", async () => {
    const a = await onboardVendor();
    const b = await onboardVendor();
    const afo = await asService((sql) => categoryId(sql, "ankle-foot-orthoses"));
    const base = { categoryId: afo, name: "Hinged AFO", sku: `AFO-${uniq()}`, shortDescription: "Hinged ankle-foot orthosis.", description: "Thermoplastic hinged ankle-foot orthosis with adjustable straps for daily wear.", sellingMode: "fixed", price: "12000", stock: "2" };
    await expect(saveProduct(a.viewer, a.vendorId, null, form({ ...base, "attr.side": "Upside down" }))).rejects.toMatchObject({ fieldErrors: { "attr.side": expect.any(String) } });
    await expect(saveProduct(a.viewer, a.vendorId, null, form({ ...base, compareAt: "11000" }))).rejects.toThrow(/higher/);
    const id = await saveProduct(a.viewer, a.vendorId, null, form({ ...base, "attr.side": "Left" }));
    expect(await asService((sql) => one<{ attributes: Record<string, unknown> }>(sql, "select attributes from products where id = $1", [id]))).toMatchObject({ attributes: { side: "Left" } });
    // Vendor B can't touch vendor A's product in any way.
    await expect(saveProduct(b.viewer, b.vendorId, id, form({ ...base }))).rejects.toThrow(/not found/i);
    await expect(submitForApproval(b.viewer, id)).rejects.toThrow(/not found/i);
    await expect(saveProduct(b.viewer, a.vendorId, null, form({ ...base, sku: "X1" }))).rejects.toThrow(/access/i);
    // Approved + published, then a content edit sends it back for review and hides it.
    await addProductImage(a.viewer, id, await pngFile(), "AFO");
    await submitForApproval(a.viewer, id);
    await actAs(reviewerId);
    await moderateProduct(id, "approve", null);
    await setPublished(a.viewer, id, true);
    await saveProduct(a.viewer, a.vendorId, id, form({ ...base, name: "Hinged AFO (paediatric)" }));
    expect(await asService((sql) => one(sql, "select approval_status, publication_status from products where id = $1", [id]))).toEqual({ approval_status: "pending", publication_status: "unpublished" });
  });
});

describe("payment webhook", () => {
  const secret = () => process.env.PAYSTACK_SECRET_KEY!;
  const sign = (raw: string) => createHmac("sha512", secret()).update(raw).digest("hex");

  it("rejects bad signatures, re-verifies with the provider, and ignores duplicates", async () => {
    const owner = await makeUser();
    const vendorId = await submitVendorApplication(await actAs(owner.id), application());
    await actAs(reviewerId);
    await decideVendor(vendorId, "approve", null);
    await startSubscriptionPayment(await actAs(owner.id), { kind: "vendor", id: vendorId }, "prompt");
    const intent = (await lastIntent())!;
    const raw = JSON.stringify({ event: "charge.success", data: { id: 991, reference: intent.reference, status: "success", amount: intent.amount_minor, currency: "KES" } });
    expect((await handleWebhook(raw, new Headers({ "x-paystack-signature": "0".repeat(128) }))).status).toBe(401);
    // Correctly signed, but the provider's own API says it's still pending: nothing is activated.
    expect(await handleWebhook(raw, new Headers({ "x-paystack-signature": sign(raw) }))).toEqual({ status: 200, outcome: "noop:pending" });
    expect((await subscriptionOf(vendorId))!.can_sell).toBe(false);
    pay.succeed(intent.reference, intent.amount_minor);
    const raw2 = JSON.stringify({ event: "charge.success", data: { id: 992, reference: intent.reference, status: "success" } });
    expect(await handleWebhook(raw2, new Headers({ "x-paystack-signature": sign(raw2) }))).toEqual({ status: 200, outcome: "applied:succeeded" });
    expect(await handleWebhook(raw2, new Headers({ "x-paystack-signature": sign(raw2) }))).toEqual({ status: 200, outcome: "duplicate" });
    expect((await subscriptionOf(vendorId))!.can_sell).toBe(true);
  });
});
