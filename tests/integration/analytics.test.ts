import { beforeAll, describe, expect, it } from "vitest";
import { rangeAnalytics, resolveRange } from "@/server/admin/analytics";
import { asService, one } from "@/server/db";
import { addToCart } from "@/server/orders/cart";
import { placeOrder } from "@/server/orders/checkout";
import { applyResult } from "@/server/payments/intents";
import { installFakePayments, type FakeProvider } from "../helpers/fakePayments";
import { form } from "../helpers/files";
import { makeProduct, makeUser, makeVendor } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let pay: FakeProvider;
let financeId: string;
beforeAll(async () => {
  pay = installFakePayments();
  financeId = (await makeUser({ role: "finance" })).id;
});

describe("date ranges", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  it("resolves presets in Nairobi days and picks a bucket size", () => {
    expect(resolveRange({ preset: "7d" }, now)).toMatchObject({ fromDay: "2026-11-27", toDay: "2026-12-03", days: 7, grain: "day" });
    expect(resolveRange({ preset: "90d" }, now)).toMatchObject({ days: 90, grain: "week" });
    expect(resolveRange({ preset: "12m" }, now)).toMatchObject({ days: 365, grain: "month" });
    expect(resolveRange({ preset: "ytd" }, now)).toMatchObject({ fromDay: "2026-01-01", grain: "month" });
    expect(resolveRange({}, now)).toMatchObject({ preset: "30d", days: 30 });
    // Late evening UTC is already the next day in Nairobi.
    expect(resolveRange({ preset: "7d" }, new Date("2026-12-03T22:30:00Z")).toDay).toBe("2026-12-04");
  });

  it("accepts a valid custom range and ignores a backwards or malformed one", () => {
    const r = resolveRange({ from: "2026-11-01", to: "2026-11-30" }, now);
    expect(r).toMatchObject({ preset: "custom", days: 30 });
    expect(r.from.toISOString()).toBe("2026-10-31T21:00:00.000Z");
    expect(resolveRange({ from: "2026-11-30", to: "2026-11-01" }, now).preset).toBe("30d");
    expect(resolveRange({ from: "nope", to: "2026-11-01" }, now).preset).toBe("30d");
    expect(() => resolveRange({ from: "2020-01-01", to: "2026-01-01" }, now)).toThrow(/three years/);
  });
});

describe("range analytics", () => {
  it("reports only recorded payments, bucketed, with category and product breakdowns", async () => {
    await actAs(financeId);
    const r = resolveRange({ preset: "7d" });
    const before = await rangeAnalytics(r, "KES");

    const vendor = await makeVendor();
    const product = await makeProduct(vendor, { price: 125000 });
    const customer = await makeUser();
    await addToCart(customer.id, product.variantId, 2);
    const { orderId } = await placeOrder(await actAs(customer.id), form({ recipient: "Amina Otieno", phone: "0722000111", line1: "Ngong Road", line2: "", city: "Nairobi", region: "Nairobi" }));
    const intent = (await asService((sql) => one<{ reference: string; amount_minor: number }>(sql, "select reference, amount_minor from commerce.payment_intents where purpose_id = $1", [orderId])))!;
    // An unpaid order must not count.
    await actAs(financeId);
    expect((await rangeAnalytics(r, "KES")).totals.orders).toBe(before.totals.orders);

    pay.succeed(intent.reference, Number(intent.amount_minor));
    await applyResult(intent.reference, await pay.verify(intent.reference), "webhook");
    await actAs(financeId);
    const after = await rangeAnalytics(r, "KES");
    expect(after.totals.orders).toBe(before.totals.orders + 1);
    expect(Number(after.totals.gmv) - Number(before.totals.gmv)).toBe(Number(intent.amount_minor));
    expect(after.series).toHaveLength(7);
    expect(after.series.reduce((s, b) => s + Number(b.gmv), 0)).toBe(Number(after.totals.gmv));
    expect(after.products.find((p) => p.count === 2 && Number(p.amount) === 250000)).toBeTruthy();
    expect(after.categories.length).toBeGreaterThan(0);

    await actAs(customer.id);
    await expect(rangeAnalytics(r)).rejects.toThrow(/access/i);
  });
});
