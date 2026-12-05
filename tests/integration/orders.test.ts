import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asService, one } from "@/server/db";
import { addToCart } from "@/server/orders/cart";
import { expireUnpaidOrders, placeOrder } from "@/server/orders/checkout";
import { advanceVendorOrder, confirmDelivery } from "@/server/orders/fulfilment";
import { approvePayout, buildPayouts, savePayoutAccount } from "@/server/orders/payouts";
import { orderDetail, vendorOrderDetail } from "@/server/orders/queries";
import { requestRefund, reviewRefund } from "@/server/orders/refunds";
import { applyResult } from "@/server/payments/intents";
import { handleWebhook } from "@/server/payments/webhook";
import { installFakePayments, type FakeProvider } from "../helpers/fakePayments";
import { form } from "../helpers/files";
import { makeProduct, makeUser, makeVendor } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let pay: FakeProvider;
let financeId: string;
beforeAll(async () => {
  pay = installFakePayments();
  financeId = (await makeUser({ role: "super_admin" })).id;
});

const address = { recipient: "Amina Otieno", phone: "0722000111", line1: "Ngong Road, Prestige Plaza", line2: "", city: "Nairobi", region: "Nairobi" };
const sign = (raw: string) => createHmac("sha512", process.env.PAYSTACK_SECRET_KEY!).update(raw).digest("hex");
const webhook = (body: object) => { const raw = JSON.stringify(body); return handleWebhook(raw, new Headers({ "x-paystack-signature": sign(raw) })); };

const stockOf = (variantId: string) => asService((sql) => one<{ stock: number }>(sql, "select stock from product_variants where id = $1", [variantId])).then((r) => r!.stock);
const ledgerSum = (refId: string) => asService((sql) => one<{ n: number }>(sql, "select coalesce(sum(amount_minor), 0)::bigint n from commerce.ledger_entries where ref_id = $1", [refId])).then((r) => Number(r!.n));

async function setDelivery(storeId: string, fee: number) {
  await asService((sql) => sql.query("update stores set delivery_fee_minor = $2 where id = $1", [storeId, fee]));
}

/** Customer buys from the given products, returns the order and its intent. */
async function buy(customerId: string, lines: { variantId: string; qty: number }[]) {
  const viewer = await actAs(customerId);
  for (const l of lines) await addToCart(customerId, l.variantId, l.qty);
  const { orderId } = await placeOrder(viewer, form(address));
  const intent = (await asService((sql) => one<{ reference: string; amount_minor: number }>(sql, "select reference, amount_minor from commerce.payment_intents where purpose_id = $1 and status in ('created', 'pending')", [orderId])))!;
  return { orderId, intent, viewer };
}

async function pay_(ref: string, amount: number) {
  pay.succeed(ref, amount);
  return applyResult(ref, await pay.verify(ref), "webhook");
}

describe("multi-vendor checkout", () => {
  it("splits by seller, reserves stock, charges server-side prices and records a balanced ledger", async () => {
    const a = await makeVendor();
    const b = await makeVendor();
    await setDelivery(a.storeId, 30000);
    await setDelivery(b.storeId, 0);
    const pa = await makeProduct(a, { price: 450000, stock: 3 });
    const pb = await makeProduct(b, { price: 120000, stock: 10, category: "wheelchairs" });
    const customer = await makeUser();
    const { orderId, intent } = await buy(customer.id, [{ variantId: pa.variantId, qty: 2 }, { variantId: pb.variantId, qty: 1 }]);

    expect(intent.amount_minor).toBe(2 * 450000 + 120000 + 30000);
    expect(await stockOf(pa.variantId)).toBe(1);
    const parts = await asService((sql) => sql.query<{ vendor_id: string; subtotal_minor: number; delivery_minor: number; commission_minor: number; vendor_net_minor: number; fulfilment_status: string }>(
      "select vendor_id, subtotal_minor, delivery_minor, commission_minor, vendor_net_minor, fulfilment_status from commerce.vendor_orders where order_id = $1 order by subtotal_minor desc", [orderId]));
    expect(parts).toEqual([
      { vendor_id: a.id, subtotal_minor: 900000, delivery_minor: 30000, commission_minor: 0, vendor_net_minor: 930000, fulfilment_status: "awaiting_payment" },
      { vendor_id: b.id, subtotal_minor: 120000, delivery_minor: 0, commission_minor: 0, vendor_net_minor: 120000, fulfilment_status: "awaiting_payment" },
    ]);
    expect(await asService((sql) => one<{ n: number }>(sql, "select count(*)::int n from commerce.cart_items i join commerce.carts c on c.id = i.cart_id where c.user_id = $1", [customer.id]))).toEqual({ n: 0 });

    // Vendors see nothing until it's paid.
    expect(await vendorOrderDetail(a.id, (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.vendor_orders where order_id = $1 and vendor_id = $2", [orderId, a.id])))!.id)).toBeNull();

    await pay_(intent.reference, intent.amount_minor);
    const order = await asService((sql) => one<{ status: string; payment_status: string }>(sql, "select status, payment_status from commerce.orders where id = $1", [orderId]));
    expect(order).toEqual({ status: "paid", payment_status: "paid" });
    expect(await ledgerSum(orderId)).toBe(0);
    const owed = await asService((sql) => sql.query<{ vendor_id: string; n: number }>(
      "select vendor_id, -sum(amount_minor)::bigint n from commerce.ledger_entries where ref_id = $1 and account = 'vendor_payable' group by vendor_id", [orderId]));
    expect(Object.fromEntries(owed.map((o) => [o.vendor_id, Number(o.n)]))).toEqual({ [a.id]: 930000, [b.id]: 120000 });
  });

  it("never oversells and refuses items that stopped being sold", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 100000, stock: 1 });
    const c1 = await makeUser();
    const c2 = await makeUser();
    await addToCart(c1.id, p.variantId, 1);
    await addToCart(c2.id, p.variantId, 1);
    await placeOrder(await actAs(c1.id), form(address));
    await expect(placeOrder(await actAs(c2.id), form(address))).rejects.toThrow(/Not enough stock/);
    expect(await stockOf(p.variantId)).toBe(0);

    const q = await makeProduct(v, { price: 50000, stock: 5 });
    const c3 = await makeUser();
    await addToCart(c3.id, q.variantId, 1);
    await asService((sql) => sql.query("update products set publication_status = 'unpublished' where id = $1", [q.id]));
    await expect(placeOrder(await actAs(c3.id), form(address))).rejects.toThrow(/no longer available/);
    expect(await stockOf(q.variantId)).toBe(5);
  });

  it("applies commission only from an approved, active rule", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 200000, stock: 5 });
    await asService((sql) => sql.query("insert into commerce.commission_rules (scope, vendor_id, rate_bps, is_active) values ('vendor', $1, 1000, false)", [v.id]));
    const first = await buy((await makeUser()).id, [{ variantId: p.variantId, qty: 1 }]);
    expect(await asService((sql) => one(sql, "select commission_minor from commerce.vendor_orders where order_id = $1", [first.orderId]))).toEqual({ commission_minor: 0 });
    await asService((sql) => sql.query("update commerce.commission_rules set is_active = true, approved_by = $2, approved_at = now() where vendor_id = $1", [v.id, financeId]));
    const second = await buy((await makeUser()).id, [{ variantId: p.variantId, qty: 1 }]);
    expect(await asService((sql) => one(sql, "select commission_minor, vendor_net_minor from commerce.vendor_orders where order_id = $1", [second.orderId]))).toEqual({ commission_minor: 20000, vendor_net_minor: 180000 });
    await pay_(second.intent.reference, second.intent.amount_minor);
    expect(await ledgerSum(second.orderId)).toBe(0);
  });

  it("expires unpaid orders, releases stock, and handles a payment that arrives late", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 80000, stock: 2 });
    const { orderId, intent } = await buy((await makeUser()).id, [{ variantId: p.variantId, qty: 2 }]);
    expect(await stockOf(p.variantId)).toBe(0);
    expect(await expireUnpaidOrders(new Date(Date.now() + 2 * 3600e3))).toBeGreaterThanOrEqual(1);
    expect(await stockOf(p.variantId)).toBe(2);
    expect(await asService((sql) => one(sql, "select status from commerce.orders where id = $1", [orderId]))).toEqual({ status: "expired" });

    // Someone else buys the stock, then the first payment lands: it must be refunded, not fulfilled.
    await buy((await makeUser()).id, [{ variantId: p.variantId, qty: 2 }]);
    pay.succeed(intent.reference, intent.amount_minor);
    await asService((sql) => sql.query("update commerce.payment_intents set status = 'pending' where reference = $1", [intent.reference]));
    await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
    expect(await asService((sql) => one(sql, "select status from commerce.orders where id = $1", [orderId]))).toEqual({ status: "expired" });
    expect(await asService((sql) => one(sql, "select status, amount_minor from commerce.refunds where order_id = $1", [orderId]))).toEqual({ status: "approved", amount_minor: 160000 });
    expect(await ledgerSum(orderId)).toBe(0);
    expect(await stockOf(p.variantId)).toBe(0);
  });
});

describe("fulfilment, payouts and refunds", () => {
  it("keeps vendors and customers inside their own orders", async () => {
    const a = await makeVendor();
    const b = await makeVendor();
    const p = await makeProduct(a, { price: 100000, stock: 5 });
    const { orderId, intent } = await buy((await makeUser()).id, [{ variantId: p.variantId, qty: 1 }]);
    await pay_(intent.reference, intent.amount_minor);
    const voId = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.vendor_orders where order_id = $1", [orderId])))!.id;
    expect(await vendorOrderDetail(b.id, voId)).toBeNull();
    await expect(advanceVendorOrder(await actAs(b.ownerId), voId, "processing")).rejects.toThrow(/access/i);
    expect(await orderDetail(await actAs((await makeUser()).id), orderId)).toBeNull();
    // Vendors can't declare their own deliveries (that would release their payout).
    await advanceVendorOrder(await actAs(a.ownerId), voId, "processing");
    await expect(advanceVendorOrder(await actAs(a.ownerId), voId, "delivered" as never)).rejects.toThrow(/can't be marked/);
    await expect(confirmDelivery(await actAs(a.ownerId), voId)).rejects.toThrow(/not found/i);
  });

  it("pays a vendor only after delivery, the hold period, approval and a confirmed transfer", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 300000, stock: 5 });
    const customer = await makeUser();
    const { orderId, intent } = await buy(customer.id, [{ variantId: p.variantId, qty: 1 }]);
    await pay_(intent.reference, intent.amount_minor);
    const voId = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.vendor_orders where order_id = $1", [orderId])))!.id;
    const owner = await actAs(v.ownerId);
    await advanceVendorOrder(owner, voId, "processing");
    await advanceVendorOrder(owner, voId, "shipped", { carrier: "G4S", trackingNumber: "KE123" });
    const payoutOf = () => asService((sql) => one<{ id: string; status: string; amount_minor: number } | null>(sql, "select p.id, p.status, p.amount_minor from commerce.payouts p join commerce.vendor_orders vo on vo.payout_id = p.id where vo.id = $1", [voId]));

    await buildPayouts(new Date(Date.now() + 30 * 864e5), { force: true });
    expect(await payoutOf()).toBeNull(); // shipped isn't delivered
    await confirmDelivery(await actAs(customer.id), voId);
    expect(await asService((sql) => one(sql, "select status from commerce.orders where id = $1", [orderId]))).toEqual({ status: "delivered" });
    await buildPayouts(new Date(), { force: true });
    expect(await payoutOf()).toBeNull(); // inside the hold period
    await buildPayouts(new Date(Date.now() + 8 * 864e5), { force: true });
    const payout = (await payoutOf())!;
    expect(payout).toMatchObject({ status: "pending_approval", amount_minor: 300000 });

    await actAs(v.ownerId);
    await expect(approvePayout(payout.id)).rejects.toThrow(/access/i);
    await actAs(financeId);
    await expect(approvePayout(payout.id)).rejects.toThrow(/payout details/);
    await savePayoutAccount(owner, v.id, form({ method: "mpesa", accountName: "Vendor Owner", number: "0711222333" }));
    const acct = await asService((sql) => one<{ masked_number: string; details_encrypted: Buffer }>(sql, "select masked_number, details_encrypted from vendor_payout_accounts where vendor_id = $1", [v.id]));
    expect(acct!.masked_number).toMatch(/2333$/);
    expect(Buffer.from(acct!.details_encrypted).toString("utf8")).not.toContain("711222333");
    await actAs(financeId);
    await approvePayout(payout.id);
    expect(pay.transfers.at(-1)).toMatchObject({ reference: payout.id, amountMinor: 300000 });
    expect((await payoutOf())!.status).toBe("processing");
    expect(await webhook({ event: "transfer.success", data: { id: 7001, reference: payout.id, status: "success" } })).toEqual({ status: 200, outcome: "payout:paid" });
    expect((await payoutOf())!.status).toBe("paid");
    const owedNow = await asService((sql) => one<{ n: number }>(sql, "select coalesce(sum(amount_minor), 0)::bigint n from commerce.ledger_entries where account = 'vendor_payable' and vendor_id = $1", [v.id]));
    expect(Number(owedNow!.n)).toBe(0);
  });

  it("refunds through finance approval and blocks the payout for that part", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 150000, stock: 5 });
    const customer = await makeUser();
    const { orderId, intent } = await buy(customer.id, [{ variantId: p.variantId, qty: 1 }]);
    await pay_(intent.reference, intent.amount_minor);
    const voId = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.vendor_orders where order_id = $1", [orderId])))!.id;
    await advanceVendorOrder(await actAs(v.ownerId), voId, "processing");
    await advanceVendorOrder(await actAs(v.ownerId), voId, "shipped");
    await confirmDelivery(await actAs(customer.id), voId);
    await expect(requestRefund(await actAs((await makeUser()).id), voId, "Not mine but trying anyway")).rejects.toThrow(/not found/i);
    await requestRefund(await actAs(customer.id), voId, "The brace arrived cracked along the hinge.");
    await expect(requestRefund(await actAs(customer.id), voId, "Asking a second time for money")).rejects.toThrow(/already open/);
    await buildPayouts(new Date(Date.now() + 30 * 864e5), { force: true });
    expect(await asService((sql) => one(sql, "select payout_id from commerce.vendor_orders where id = $1", [voId]))).toEqual({ payout_id: null });

    const refundId = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.refunds where vendor_order_id = $1", [voId])))!.id;
    await actAs(customer.id);
    await expect(reviewRefund(refundId, "approve", null)).rejects.toThrow(/access/i);
    await actAs(financeId);
    await reviewRefund(refundId, "approve", null);
    expect(pay.refunds.at(-1)).toEqual({ reference: intent.reference, amountMinor: 150000 });
    expect(await webhook({ event: "refund.processed", data: { id: 8001, transaction_reference: intent.reference, status: "processed" } })).toEqual({ status: 200, outcome: "refund:completed" });
    expect(await asService((sql) => one(sql, "select status, payment_status from commerce.orders where id = $1", [orderId]))).toEqual({ status: "refunded", payment_status: "refunded" });
    expect(await ledgerSum(refundId)).toBe(0);
    const owed = await asService((sql) => one<{ n: number }>(sql, "select coalesce(sum(amount_minor), 0)::bigint n from commerce.ledger_entries where account = 'vendor_payable' and vendor_id = $1", [v.id]));
    expect(Number(owed!.n)).toBe(0);
  });

  it("a vendor cancellation releases stock and starts a full refund for that part", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 90000, stock: 3 });
    const { orderId, intent } = await buy((await makeUser()).id, [{ variantId: p.variantId, qty: 2 }]);
    await pay_(intent.reference, intent.amount_minor);
    const voId = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.vendor_orders where order_id = $1", [orderId])))!.id;
    await expect(advanceVendorOrder(await actAs(v.ownerId), voId, "cancelled", {})).rejects.toThrow(/why/);
    await advanceVendorOrder(await actAs(v.ownerId), voId, "cancelled", { note: "Size out of stock at supplier" });
    expect(await stockOf(p.variantId)).toBe(3);
    expect(await asService((sql) => one(sql, "select status, amount_minor from commerce.refunds where vendor_order_id = $1", [voId]))).toEqual({ status: "approved", amount_minor: 180000 });
    expect(await asService((sql) => one(sql, "select status from commerce.orders where id = $1", [orderId]))).toEqual({ status: "cancelled" });
  });
});
