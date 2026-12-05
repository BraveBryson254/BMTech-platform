import { afterEach, describe, expect, it } from "vitest";
import { asService, one } from "@/server/db";
import { clearManualRate, convert, effectiveRate, refreshRates, setManualRate } from "@/server/fx";
import { setFxProvider } from "@/server/fx/providers";
import { applyResult } from "@/server/payments/intents";
import { cancelSubscription, resumeSubscription, runSubscriptionCycle, startSubscriptionPayment } from "@/server/subscriptions";
import { form } from "../helpers/files";
import { installFakePayments } from "../helpers/fakePayments";
import { makeProvider, makeService, makeUser } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

const pay = installFakePayments();
afterEach(() => setFxProvider(undefined));

const q = <T,>(text: string, params: unknown[] = []) => asService((sql) => sql.query<T & Record<string, unknown>>(text, params));
const setRate = (rate: number) => q("insert into fx_rates (base, quote, rate, is_active) values ('USD', 'KES', $1, true) on conflict (base, quote) do update set rate = excluded.rate, is_active = true", [rate]);
const providerState = (id: string) => asService((sql) => one<{ status: string; listable: boolean; visible: number; cancel_at_period_end: boolean }>(sql,
  `select s.status, s.cancel_at_period_end, app.provider_listable($1) listable,
          (select count(*)::int from services sv where sv.provider_id = $1 and app.service_visible(sv)) visible
     from commerce.subscriptions s where s.provider_id = $1`, [id]));

async function payLatest(userId: string) {
  const intent = (await q<{ id: string; reference: string; amount_minor: number; currency: string }>(
    "select id, reference, amount_minor, currency from commerce.payment_intents where user_id = $1 order by created_at desc limit 1", [userId]))[0];
  pay.succeed(intent.reference, intent.amount_minor);
  await applyResult(intent.reference, await pay.verify(intent.reference), "test");
  return intent;
}

describe("provider subscriptions", () => {
  it("a verified provider is listed only while paid up; grace keeps them listed; suspension hides; paying restores", async () => {
    await setRate(130);
    const p = await makeProvider({ subscription: "none" });
    await makeService(p);
    expect(await providerState(p.id)).toMatchObject({ status: "pending_payment", listable: false, visible: 0 });

    const owner = await actAs(p.ownerId);
    await startSubscriptionPayment(owner, { kind: "provider", id: p.id }, "prompt");
    const intent = await payLatest(p.ownerId);
    expect(intent.amount_minor).toBe(130000); // USD 10.00 × 130, no margin
    expect(await providerState(p.id)).toMatchObject({ status: "active", listable: true, visible: 1 });

    const inv = (await q<{ fx_rate: string; fx_source: string; provider_id: string }>("select fx_rate, fx_source, provider_id from commerce.subscription_invoices where provider_id = $1", [p.id]))[0];
    expect(inv).toMatchObject({ fx_source: "manual", provider_id: p.id });
    expect(Number(inv.fx_rate)).toBe(130);
    const ledger = await q<{ account: string; amount_minor: number; provider_id: string | null }>(
      "select account, amount_minor, provider_id from commerce.ledger_entries where ref_type = 'subscription_invoice' and provider_id = $1", [p.id]);
    expect(ledger).toEqual([{ account: "subscription_revenue", amount_minor: -130000, provider_id: p.id }]);

    // A later rate change never touches the paid invoice.
    await setRate(140);
    expect(Number((await q<{ fx_rate: string }>("select fx_rate from commerce.subscription_invoices where provider_id = $1", [p.id]))[0].fx_rate)).toBe(130);

    // Lapse: grace, then suspension. Bookings already made are untouched.
    const end = (await q<{ current_period_end: Date }>("select current_period_end from commerce.subscriptions where provider_id = $1", [p.id]))[0].current_period_end;
    await runSubscriptionCycle(new Date(end.getTime() + 3600e3));
    expect(await providerState(p.id)).toMatchObject({ status: "grace_period", listable: true });
    await q("update commerce.subscriptions set current_period_end = now() - interval '8 days', grace_until = now() - interval '1 day' where provider_id = $1", [p.id]);
    expect((await providerState(p.id))!.listable).toBe(false);
    await runSubscriptionCycle();
    expect(await providerState(p.id)).toMatchObject({ status: "suspended", listable: false, visible: 0 });

    await startSubscriptionPayment(owner, { kind: "provider", id: p.id }, "prompt");
    await payLatest(p.ownerId);
    expect(await providerState(p.id)).toMatchObject({ status: "active", listable: true });

    const history = await q<{ to_status: string }>(
      "select e.to_status from commerce.subscription_events e join commerce.subscriptions s on s.id = e.subscription_id where s.provider_id = $1 order by e.id", [p.id]);
    expect(history.map((h) => h.to_status)).toEqual(["pending_payment", "active", "grace_period", "suspended", "active"]);
  });

  it("cancel at period end, resume, then cancellation takes effect without grace; nothing is deleted", async () => {
    const p = await makeProvider({ subscription: "active" });
    const owner = await actAs(p.ownerId);
    const s = { kind: "provider" as const, id: p.id };
    await cancelSubscription(owner, s, "Taking a break");
    expect(await providerState(p.id)).toMatchObject({ status: "active", cancel_at_period_end: true, listable: true });
    await resumeSubscription(owner, s);
    expect((await providerState(p.id))!.cancel_at_period_end).toBe(false);
    await cancelSubscription(owner, s, "");
    const end = (await q<{ current_period_end: Date }>("select current_period_end from commerce.subscriptions where provider_id = $1", [p.id]))[0].current_period_end;
    const r = await runSubscriptionCycle(new Date(end.getTime() + 60e3));
    expect(r.cancelled).toBeGreaterThanOrEqual(1);
    expect(await providerState(p.id)).toMatchObject({ status: "cancelled", listable: false });
    expect((await q("select 1 from providers where id = $1", [p.id])).length).toBe(1);
    await expect(cancelSubscription(owner, s, "")).rejects.toThrow(/no running subscription/);
  });

  it("can't pay for someone else's subscription, or before verification", async () => {
    const p = await makeProvider({ subscription: "none" });
    const stranger = await actAs((await makeUser()).id);
    await expect(startSubscriptionPayment(stranger, { kind: "provider", id: p.id }, "prompt")).rejects.toThrow(/access/i);
    const pending = await makeProvider({ status: "pending_verification", subscription: "none" });
    await expect(startSubscriptionPayment(await actAs(pending.ownerId), { kind: "provider", id: pending.id }, "prompt")).rejects.toThrow(/verified/);
  });

  it("the launch switch lists providers without a subscription; exemption works per provider", async () => {
    const p = await makeProvider({ subscription: "none" });
    expect((await providerState(p.id))!.listable).toBe(false);
    await q("update providers set subscription_exempt = true where id = $1", [p.id]);
    expect((await providerState(p.id))!.listable).toBe(true);
    await q("update providers set subscription_exempt = false where id = $1", [p.id]);
    await q("update settings set value = 'false' where key = 'subscriptions.providers_required'");
    expect((await providerState(p.id))!.listable).toBe(true);
    await q("update settings set value = 'true' where key = 'subscriptions.providers_required'");
  });

  it("future tiers exist but stay inactive and unpriced", async () => {
    const plans = await q<{ code: string; is_active: boolean; price_minor: number | null }>("select code, is_active, price_minor from commerce.subscription_plans where tier <> 'standard' order by code");
    expect(plans).toHaveLength(6);
    expect(plans.every((p) => !p.is_active && p.price_minor === null)).toBe(true);
    await expect(q("update commerce.subscription_plans set is_active = true where code = 'vendor-premium'")).rejects.toThrow();
  });
});

describe("exchange rates", () => {
  it("override beats the API; fresh API rate is used once the override is off; stale falls back or blocks", async () => {
    const admin = await makeUser({ role: "finance" });
    await actAs(admin.id);
    await q("delete from fx_rates where base = 'USD' and quote = 'EUR'");
    setFxProvider({ name: "fake", async latest(base) { return { base, at: new Date(), rates: { KES: 129.25, EUR: 0.92 } }; } });
    await q(`update settings set value = '["USD/KES", "USD/EUR"]' where key = 'fx.pairs'`);
    await q(`update settings set value = '"fake"' where key = 'fx.provider'`);
    expect(await refreshRates()).toMatchObject({ provider: "fake", stored: 2 });

    await setManualRate(form({ base: "usd", quote: "kes", rate: "131", note: "Bank rate today" }));
    expect(await asService((sql) => effectiveRate(sql, "USD", "KES"))).toMatchObject({ rate: 131, source: "manual" });
    await clearManualRate("USD", "KES");
    expect(await asService((sql) => effectiveRate(sql, "USD", "KES"))).toMatchObject({ rate: 129.25, source: "api:fake", stale: false });

    // Stale: last_known keeps working (flagged); block refuses.
    await q("update settings set value = '0' where key = 'fx.max_age_hours'");
    expect(await asService((sql) => effectiveRate(sql, "USD", "EUR"))).toMatchObject({ rate: 0.92, stale: true });
    await q(`update settings set value = '"block"' where key = 'fx.fallback'`);
    expect(await asService((sql) => effectiveRate(sql, "USD", "EUR"))).toBeNull();
    await q(`update settings set value = '"last_known"' where key = 'fx.fallback'`);
    await q("update settings set value = '36' where key = 'fx.max_age_hours'");
    await q(`update settings set value = '"manual"' where key = 'fx.provider'`);
    await q(`update settings set value = '["USD/KES"]' where key = 'fx.pairs'`);

    const audits = await q<{ action: string }>("select action from audit.events where actor_id = $1 order by id", [admin.id]);
    expect(audits.map((a) => a.action)).toEqual(["fx.override", "fx.override_off"]);
    await expect(q("update fx_rate_history set rate = 1")).rejects.toThrow();
  });

  it("applies the margin once with exact integer rounding, and needs finance permission to override", async () => {
    await setRate(129.5);
    await q("update settings set value = '150' where key = 'fx.margin_bps'");
    // 1000 × 129.5 × 1.015 = 131442.5 → half-up → 131443
    expect((await asService((sql) => convert(sql, 1000, "USD", "KES")))!.amountMinor).toBe(131443);
    await q("update settings set value = '0' where key = 'fx.margin_bps'");
    expect((await asService((sql) => convert(sql, 1000, "USD", "KES")))!.amountMinor).toBe(129500);
    await actAs((await makeUser({ role: "content" })).id);
    await expect(setManualRate(form({ base: "USD", quote: "KES", rate: "1", note: "nope" }))).rejects.toThrow(/access/i);
  });

  it("a failing provider stores nothing and reports the error", async () => {
    await q(`update settings set value = '"fake"' where key = 'fx.provider'`);
    setFxProvider({ name: "fake", async latest() { throw new Error("timeout"); } });
    expect(await refreshRates()).toMatchObject({ stored: 0, error: "timeout" });
    await q(`update settings set value = '"manual"' where key = 'fx.provider'`);
  });
});

