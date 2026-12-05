import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asService, one } from "@/server/db";
import { decideCommission, proposeCommission } from "@/server/admin/settings";
import { productCommission, refundShare, serviceCommission } from "@/server/commission";
import { addToCart } from "@/server/orders/cart";
import { placeOrder } from "@/server/orders/checkout";
import { acceptItem, advanceVendorOrder, confirmDelivery } from "@/server/orders/fulfilment";
import { approvePayout, buildPayouts, recordManualPayout, savePayoutAccount } from "@/server/orders/payouts";
import { issueRefund } from "@/server/orders/refunds";
import { applyResult } from "@/server/payments/intents";
import { reverse } from "@/server/payments/ledger";
import { decideRoute } from "@/server/payments/routing";
import { handleWebhook } from "@/server/payments/webhook";
import { installFakePayments, type FakeProvider } from "../helpers/fakePayments";
import { form } from "../helpers/files";
import { makeProduct, makeProvider, makeUser, makeVendor } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let pay: FakeProvider;
let superId: string;
let financeId: string;
beforeAll(async () => {
  pay = installFakePayments();
  superId = (await makeUser({ role: "super_admin" })).id;
  financeId = (await makeUser({ role: "finance" })).id;
});

const address = { recipient: "Amina Otieno", phone: "0722000111", line1: "Ngong Road, Prestige Plaza", line2: "", city: "Nairobi", region: "Nairobi" };
const sign = (raw: string) => createHmac("sha512", process.env.PAYSTACK_SECRET_KEY!).update(raw).digest("hex");
const webhook = (body: object) => { const raw = JSON.stringify(body); return handleWebhook(raw, new Headers({ "x-paystack-signature": sign(raw) })); };
const setting = (key: string, value: unknown) => asService((sql) => sql.query("update settings set value = $2::jsonb where key = $1", [key, JSON.stringify(value)]));
const catId = (slug: string) => asService((sql) => one<{ id: string }>(sql, "select id from categories where slug = $1", [slug])).then((r) => r!.id);
const sum = (where: string, args: unknown[]) => asService((sql) => one<{ n: number }>(sql, `select coalesce(sum(amount_minor), 0)::bigint n from commerce.ledger_entries where ${where}`, args)).then((r) => Number(r!.n));

async function withLiveKeys<T>(fn: () => Promise<T>): Promise<T> {
  const before = process.env.PAYSTACK_SECRET_KEY;
  process.env.PAYSTACK_SECRET_KEY = "sk_live_not_a_real_key";
  try { return await fn(); } finally { process.env.PAYSTACK_SECRET_KEY = before; }
}

async function buyAndPay(productVariant: string, qty = 1) {
  const customer = await makeUser();
  const viewer = await actAs(customer.id);
  await addToCart(customer.id, productVariant, qty);
  const { orderId } = await placeOrder(viewer, form(address));
  const intent = (await asService((sql) => one<{ reference: string; amount_minor: number; route: string; split: unknown }>(sql,
    "select reference, amount_minor, route, split from commerce.payment_intents where purpose_id = $1 and status in ('created', 'pending')", [orderId])))!;
  pay.succeed(intent.reference, Number(intent.amount_minor));
  await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
  const vo = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.vendor_orders where order_id = $1", [orderId])))!;
  return { customer, orderId, voId: vo.id, intent };
}

async function deliver(vendorOwner: string, voId: string, by: string) {
  await advanceVendorOrder(await actAs(vendorOwner), voId, "processing");
  await advanceVendorOrder(await actAs(vendorOwner), voId, "shipped");
  await confirmDelivery(await actAs(by), voId);
}

async function activate(fields: Record<string, string>) {
  await actAs(financeId);
  const id = await proposeCommission(form(fields));
  await actAs(superId);
  await decideCommission(id, "approve");
  return id;
}

describe("commission engine", () => {
  it("loads the proposed launch rates switched off and lets only a Super Admin activate them", async () => {
    const seeded = await asService((sql) => sql.query<{ scope: string; rate_bps: number; is_active: boolean }>(
      "select scope, rate_bps, is_active from commerce.commission_rules where proposal_source = 'master-prompt-3.4'"));
    expect(seeded).toHaveLength(12);
    expect(seeded.every((r) => !r.is_active)).toBe(true);
    expect(seeded.filter((r) => r.rate_bps === 1200)).toHaveLength(4);
    const v = await makeVendor();
    const orthotics = await catId("orthotics");
    expect((await asService((sql) => productCommission(sql, { vendorId: v.id, categoryId: orthotics, amountMinor: 100000 }))).minor).toBe(0);

    const proposal = (await asService((sql) => one<{ id: string }>(sql, "select r.id from commerce.commission_rules r join categories c on c.id = r.category_id where c.slug = 'orthotics' and r.proposal_source is not null")))!.id;
    const ops = await makeUser({ role: "operations" });
    await actAs(ops.id);
    await expect(decideCommission(proposal, "approve")).rejects.toThrow(/access/i);
    await actAs(superId);
    await decideCommission(proposal, "approve");
    const sub = (await asService((sql) => one<{ id: string }>(sql, "select id from categories where parent_id = $1 limit 1", [orthotics])))!.id;
    expect(await asService((sql) => productCommission(sql, { vendorId: v.id, categoryId: sub, amountMinor: 100000 }))).toMatchObject({ minor: 10000, bps: 1000 });
  });

  it("applies overrides first, stores the rate on each line, and honours effective dates without touching history", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 200000, stock: 10, category: "wheelchairs" });
    const wheelchairs = await catId("wheelchairs");
    await activate({ scope: "category", categoryId: wheelchairs, rate: "8" });
    await activate({ scope: "vendor", vendorId: v.id, rate: "5" });
    const { orderId } = await buyAndPay(p.variantId);
    expect(await asService((sql) => one(sql, "select commission_minor, commission_bps from commerce.order_items where order_id = $1", [orderId])))
      .toEqual({ commission_minor: 10000, commission_bps: 500 });

    // A future rule for the same vendor: today's rate stays until its start date, then switches.
    const next = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
    await activate({ scope: "vendor", vendorId: v.id, rate: "6", effectiveFrom: next });
    const at = (d: number) => asService((sql) => productCommission(sql, { vendorId: v.id, categoryId: wheelchairs, amountMinor: 100000, at: new Date(Date.now() + d * 864e5) }));
    expect((await at(0)).bps).toBe(500);
    expect((await at(11)).bps).toBe(600);
    expect(await asService((sql) => one(sql, "select commission_minor from commerce.order_items where order_id = $1", [orderId]))).toEqual({ commission_minor: 10000 });
  });

  it("charges bookings by service category, provider override or default", async () => {
    const prov = await makeProvider();
    const physio = (await asService((sql) => one<{ id: string }>(sql, "select id from service_categories where slug = 'physiotherapy'")))!.id;
    const c = (amount: number) => asService((sql) => serviceCommission(sql, { providerId: prov.id, serviceCategoryId: physio, amountMinor: amount }));
    expect((await c(100000)).minor).toBe(0);
    const proposal = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.commission_rules where service_category_id = $1 and proposal_source is not null", [physio])))!.id;
    await actAs(superId);
    await decideCommission(proposal, "approve");
    expect(await c(100000)).toMatchObject({ minor: 12000, bps: 1200 });
    await activate({ scope: "provider", providerId: prov.id, rate: "7" });
    expect((await c(100000)).minor).toBe(7000);
  });

  it("reverses commission in proportion to a refund, never more than was charged", () => {
    expect(refundShare(20000, 200000, 50000)).toBe(5000);
    expect(refundShare(20000, 200000, 150000, 5000)).toBe(15000);
    expect(refundShare(20000, 200000, 200000, 19999)).toBe(1);
    expect(refundShare(333, 1000, 500)).toBe(167); // half up
  });
});

describe("payment routing", () => {
  it("uses controlled settlement by default and splits only when switched on and every vendor has a subaccount", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 300000, stock: 10 });
    expect((await buyAndPay(p.variantId)).intent.route).toBe("controlled");

    await setting("payments.split_enabled", true);
    expect((await buyAndPay(p.variantId)).intent.route).toBe("controlled"); // no subaccount yet
    await savePayoutAccount(await actAs(v.ownerId), v.id, form({ method: "mpesa", accountName: "Vendor Owner", number: "0711222444" }));
    await asService((sql) => sql.query("update vendor_payout_accounts set paystack_subaccount_code = 'ACCT_test123' where vendor_id = $1", [v.id]));
    const { intent, orderId, voId } = await buyAndPay(p.variantId);
    expect(intent.route).toBe("split");
    const net = (await asService((sql) => one<{ n: number }>(sql, "select vendor_net_minor::int n from commerce.vendor_orders where id = $1", [voId])))!.n;
    expect(net).toBe(Number(intent.amount_minor) - 30000); // the active 10% orthotics rate stays with BMTech
    expect(pay.initialized.at(-1)!.split).toEqual({ type: "flat", bearer_type: "account", subaccounts: [{ subaccount: "ACCT_test123", share: net }] });
    // Paystack settled the vendor directly: nothing is owed through BMTech, and no payout will include it.
    expect(await sum("account = 'vendor_payable' and ref_id = $1", [orderId])).toBe(0);
    expect(await asService((sql) => one(sql, "select settled_via from commerce.vendor_orders where id = $1", [voId]))).toEqual({ settled_via: "split" });
    expect(await sum("ref_id = $1", [orderId])).toBe(0);

    // Custom-made goods are never split.
    const custom = await makeProduct(v, { price: 500000, stock: 2, category: "custom-prosthetic-devices" });
    expect((await buyAndPay(custom.variantId)).intent.route).toBe("controlled");
    await setting("payments.split_enabled", false);
  });

  it("refuses controlled settlement with live keys until BMTech approves it; subscriptions are always platform revenue", async () => {
    await withLiveKeys(async () => {
      await expect(asService((sql) => decideRoute(sql, "booking"))).rejects.toThrow(/can't be paid online yet/);
      expect((await asService((sql) => decideRoute(sql, "subscription"))).route).toBe("platform");
      await setting("payments.controlled_settlement_approved", true);
      expect((await asService((sql) => decideRoute(sql, "order_quote"))).route).toBe("controlled");
      await setting("payments.controlled_settlement_approved", false);
    });
    expect((await asService((sql) => decideRoute(sql, "booking"))).route).toBe("controlled"); // test keys
  });
});

describe("refunds, recoveries and disputes", () => {
  it("refunds part of an order with proportional commission, and recovers a split-settled share from the next payout", async () => {
    const v = await makeVendor();
    await activate({ scope: "vendor", vendorId: v.id, rate: "10" });
    const p = await makeProduct(v, { price: 200000, stock: 10 });
    const { orderId, voId } = await buyAndPay(p.variantId);
    await actAs(v.ownerId);
    await expect(issueRefund({ vendorOrderId: voId }, 50000, "Strap missing")).rejects.toThrow(/access/i);
    await actAs(financeId);
    const r1 = await issueRefund({ vendorOrderId: voId }, 50000, "Strap missing from the box");
    await expect(issueRefund({ vendorOrderId: voId }, 10000, "Second while open")).rejects.toThrow(/already open/);
    await webhook({ event: "refund.processed", data: { id: 1, transaction_reference: pay.refunds.at(-1)!.reference, status: "processed" } });
    expect(await asService((sql) => one(sql, "select net_reversed_minor, commission_reversed_minor from commerce.refunds where id = $1", [r1]))).toEqual({ net_reversed_minor: 45000, commission_reversed_minor: 5000 });
    expect(await asService((sql) => one(sql, "select payment_status from commerce.orders where id = $1", [orderId]))).toEqual({ payment_status: "partially_refunded" });
    await expect(issueRefund({ vendorOrderId: voId }, 150001, "Too much money back")).rejects.toThrow(/up to/);

    // Delivered and paid out by split: a later refund becomes a recovery.
    await setting("payments.split_enabled", true);
    await asService((sql) => sql.query(
      "insert into vendor_payout_accounts (vendor_id, method, account_name, masked_number, details_encrypted, paystack_subaccount_code) values ($1, 'mpesa', 'V', '••44', '\\x00', 'ACCT_r') on conflict (vendor_id) do update set paystack_subaccount_code = 'ACCT_r'", [v.id]));
    const split = await buyAndPay(p.variantId);
    await setting("payments.split_enabled", false);
    await actAs(financeId);
    await issueRefund({ vendorOrderId: split.voId }, 100000, "Returned unused within policy");
    await webhook({ event: "refund.processed", data: { id: 2, transaction_reference: pay.refunds.at(-1)!.reference, status: "processed" } });
    expect(await asService((sql) => one(sql, "select amount_minor::int amount from commerce.recoveries where vendor_id = $1", [v.id]))).toEqual({ amount: 90000 });

    // The next payout nets the recovery.
    const third = await buyAndPay(p.variantId, 2);
    await deliver(v.ownerId, third.voId, third.customer.id);
    await buildPayouts(new Date(Date.now() + 30 * 864e5), { force: true });
    expect(await asService((sql) => one(sql, "select amount_minor::int amount, recovered_minor::int recovered from commerce.payouts where vendor_id = $1", [v.id])))
      .toEqual({ amount: 360000 - 90000, recovered: 90000 });
  });

  it("holds payouts during a card dispute and reverses the shares when it's lost", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 250000, stock: 5 });
    const { voId, intent, customer } = await buyAndPay(p.variantId);
    await deliver(v.ownerId, voId, customer.id);
    const opened = await webhook({ event: "charge.dispute.create", data: { id: 555, status: "awaiting-merchant-feedback", refund_amount: 250000, transaction: { reference: intent.reference } } });
    expect(opened).toEqual({ status: 200, outcome: "dispute:opened" });
    await buildPayouts(new Date(Date.now() + 30 * 864e5), { force: true });
    expect(await asService((sql) => one(sql, "select payout_id from commerce.vendor_orders where id = $1", [voId]))).toEqual({ payout_id: null });

    expect(await webhook({ event: "charge.dispute.resolve", data: { id: 555, status: "resolved", resolution: "declined", transaction: { reference: intent.reference } } }))
      .toEqual({ status: 200, outcome: "dispute:lost" });
    expect(await sum("account = 'vendor_payable' and vendor_id = $1", [v.id])).toBe(0);
    const d = await asService((sql) => one<{ id: string; status: string }>(sql, "select id, status from commerce.disputes where provider_reference = '555'"));
    expect(d!.status).toBe("lost");
    expect(await sum("ref_id = $1", [d!.id])).toBe(0);
  });
});

describe("settlement runs", () => {
  it("builds only on the settlement day, respects the minimum, and waits for acceptance of custom items", async () => {
    const v = await makeVendor();
    const tomorrow = (new Date(Date.now() + 3 * 3600_000).getUTCDay() + 1) % 7;
    await setting("payouts.weekday", tomorrow);
    const small = await makeProduct(v, { price: 50000, stock: 5 });
    const a = await buyAndPay(small.variantId);
    await deliver(v.ownerId, a.voId, a.customer.id);
    const later = new Date(Date.now() + 30 * 864e5);
    expect(await buildPayouts(new Date())).toBe(0); // not the settlement day
    await buildPayouts(later, { force: true });
    expect(await asService((sql) => one(sql, "select payout_id from commerce.vendor_orders where id = $1", [a.voId]))).toEqual({ payout_id: null }); // under KES 1,000

    const custom = await makeProduct(v, { price: 400000, stock: 2, category: "custom-prosthetic-devices" });
    const b = await buyAndPay(custom.variantId);
    await deliver(v.ownerId, b.voId, superId); // delivered by staff: not yet accepted by the customer
    await buildPayouts(later, { force: true });
    expect(await asService((sql) => one(sql, "select payout_id from commerce.vendor_orders where id = $1", [b.voId]))).toEqual({ payout_id: null });
    await expect(acceptItem(await actAs(superId), b.voId)).rejects.toThrow(/evidence/);
    await expect(acceptItem(await actAs((await makeUser()).id), b.voId)).rejects.toThrow(/not found/i);
    await acceptItem(await actAs(b.customer.id), b.voId);
    await buildPayouts(later, { force: true });
    expect(await asService((sql) => one(sql, "select amount_minor::int amount from commerce.payouts where vendor_id = $1", [v.id]))).toEqual({ amount: 45000 + 400000 }); // both parts now (10% orthotics rate on the first)
  });

  it("records approval without sending money while live transfers are off, then the manual reference", async () => {
    const v = await makeVendor();
    const p = await makeProduct(v, { price: 300000, stock: 5 });
    const { voId, customer } = await buyAndPay(p.variantId);
    await deliver(v.ownerId, voId, customer.id);
    await buildPayouts(new Date(Date.now() + 30 * 864e5), { force: true });
    await savePayoutAccount(await actAs(v.ownerId), v.id, form({ method: "mpesa", accountName: "Vendor Owner", number: "0711000999" }));
    const payout = (await asService((sql) => one<{ id: string }>(sql, "select id from commerce.payouts where vendor_id = $1", [v.id])))!;
    const sent = pay.transfers.length;
    await actAs(superId);
    await withLiveKeys(() => approvePayout(payout.id));
    expect(pay.transfers.length).toBe(sent);
    expect(await asService((sql) => one(sql, "select status from commerce.payouts where id = $1", [payout.id]))).toEqual({ status: "approved" });
    await expect(recordManualPayout(payout.id, "")).rejects.toThrow(/reference/);
    await recordManualPayout(payout.id, "MPESA-QWE123");
    expect(await asService((sql) => one(sql, "select status, provider_reference from commerce.payouts where id = $1", [payout.id]))).toEqual({ status: "paid", provider_reference: "manual:MPESA-QWE123" });
    expect(await sum("account = 'vendor_payable' and vendor_id = $1", [v.id])).toBe(0);
  });
});

describe("ledger", () => {
  it("corrects by reversal only, once, and refuses edits", async () => {
    const txn = (await asService((sql) => one<{ txn_id: string }>(sql, "select txn_id from commerce.ledger_entries order by id limit 1")))!.txn_id;
    const rev = await asService((sql) => reverse(sql, txn, superId, "Test correction"));
    expect(await sum("txn_id in ($1, $2)", [txn, rev])).toBe(0);
    expect(await asService((sql) => one(sql, "select count(*)::int n from commerce.ledger_entries where reverses_txn = $1 and created_by = $2", [txn, superId]))).not.toEqual({ n: 0 });
    await expect(asService((sql) => reverse(sql, txn, superId, "Again"))).rejects.toThrow(/already reversed/);
    await expect(asService((sql) => sql.query("update commerce.ledger_entries set amount_minor = 0 where txn_id = $1", [txn]))).rejects.toThrow();
  });
});
