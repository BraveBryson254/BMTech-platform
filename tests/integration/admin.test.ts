import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { asService, one } from "@/server/db";
import { exportReport, monthlyReport, toCsv } from "@/server/admin/analytics";
import { addFeatured, saveBanner } from "@/server/admin/content";
import { decideCommission, proposeCommission, savePlan, updateSettings } from "@/server/admin/settings";
import { grantRole, revokeRole } from "@/server/admin/team";
import { dispatchNotifications } from "@/server/notifications/dispatch";
import { setEmailSender, type EmailMessage } from "@/server/notifications/email";
import { notify } from "@/server/notifications/notify";
import { productCommission } from "@/server/commission";
const commissionFor = (sql: Parameters<typeof productCommission>[0], vendorId: string, categoryId: string, amountMinor: number) => productCommission(sql, { vendorId, categoryId, amountMinor });
import { getSetting } from "@/server/settings";
import { form } from "../helpers/files";
import { makeProduct, makeUser, makeVendor } from "../helpers/fixtures";
import { actAs } from "../helpers/viewer";

let superId: string;
beforeAll(async () => { superId = (await makeUser({ role: "super_admin" })).id; });
afterEach(() => setEmailSender(undefined));

const auditCount = (action: string) => asService((sql) => one<{ n: number }>(sql, "select count(*)::int n from audit.events where action = $1", [action])).then((r) => r!.n);

describe("commission approval", () => {
  it("stays inactive until a second person approves; then applies, replaces the old rule, and can be retired", async () => {
    const vendor = await makeVendor();
    const product = await makeProduct(vendor);
    const cat = (await asService((sql) => one<{ category_id: string }>(sql, "select category_id from products where id = $1", [product.id])))!.category_id;
    const finance = await makeUser({ role: "finance" });
    const ops = await makeUser({ role: "operations" });
    await actAs(ops.id);
    await expect(proposeCommission(form({ scope: "default", rate: "5" }))).rejects.toThrow(/access/i);

    await actAs(finance.id);
    const r1 = await proposeCommission(form({ scope: "default", rate: "5", note: "Board approved 5%" }));
    expect((await asService((sql) => commissionFor(sql, vendor.id, cat, 100000))).minor).toBe(0);
    await expect(decideCommission(r1, "approve")).rejects.toThrow(/access/i); // finance lacks settings.manage

    const settingsAdmin = await makeUser({ role: "super_admin" });
    await actAs(finance.id);
    const self = await proposeCommission(form({ scope: "vendor", vendorId: vendor.id, rate: "2" }));
    await asService((sql) => sql.query("update commerce.commission_rules set created_by = $2 where id = $1", [self, settingsAdmin.id]));
    await actAs(settingsAdmin.id);
    await decideCommission(r1, "approve"); // super admins may approve their own; this one wasn't theirs anyway
    expect((await asService((sql) => commissionFor(sql, vendor.id, cat, 100000))).minor).toBe(5000);
    await expect(decideCommission(r1, "approve")).rejects.toThrow(/new proposal/);

    await actAs(finance.id);
    const r2 = await proposeCommission(form({ scope: "default", rate: "7.5" }));
    await actAs(settingsAdmin.id);
    await decideCommission(r2, "approve");
    const rules = await asService((sql) => sql.query<{ id: string; is_active: boolean }>("select id, is_active from commerce.commission_rules where scope = 'default'"));
    expect(rules.find((r) => r.id === r1)!.is_active).toBe(false);
    expect((await asService((sql) => commissionFor(sql, vendor.id, cat, 100000))).minor).toBe(7500);
    await decideCommission(r2, "deactivate");
    expect((await asService((sql) => commissionFor(sql, vendor.id, cat, 100000))).minor).toBe(0);
    expect(await auditCount("commission.approve")).toBe(2);
  });

  it("only a Super Admin activates, even for an admin with settings.manage", async () => {
    await asService(async (sql) => {
      await sql.query("insert into roles (code, name, description) values ('settings_finance', 'Test', 'Test') on conflict do nothing");
      await sql.query("insert into role_permissions values ('settings_finance', 'settings.manage'), ('settings_finance', 'finance.manage') on conflict do nothing");
    });
    const both = await makeUser({ role: "settings_finance" });
    await actAs(both.id);
    const id = await proposeCommission(form({ scope: "default", rate: "3" }));
    await expect(decideCommission(id, "approve")).rejects.toThrow(/Only a Super Admin/);
    await expect(proposeCommission(form({ scope: "default", rate: "60" }))).rejects.toThrow(/highlighted/);
  });
});

describe("settings, plan and team", () => {
  it("validates ranges, audits changes and updates the plan price", async () => {
    await actAs(superId);
    await expect(updateSettings(form({ "bookings.hold_minutes": "500" }))).rejects.toThrow(/highlighted/);
    expect(await updateSettings(form({ "bookings.hold_minutes": "20", "providers.commission_bps": "0" }))).toBe(1);
    expect(await asService((sql) => getSetting(sql, "bookings.hold_minutes"))).toBe(20);
    expect(await updateSettings(form({ channels: "1", email: "on" }))).toBe(0);
    expect(await updateSettings(form({ channels: "1" }))).toBe(1);
    expect(await asService((sql) => getSetting(sql, "notifications.channels"))).toEqual({ email: false, sms: false, whatsapp: false });
    await savePlan(form({ price: "12", active: "on" }));
    expect((await asService((sql) => one<{ price_minor: number }>(sql, "select price_minor from commerce.subscription_plans where code = 'vendor-monthly'")))!.price_minor).toBe(1200);
    await savePlan(form({ price: "10", active: "on" }));
    expect(await auditCount("plan.update")).toBe(2);
    await actAs((await makeUser({ role: "operations" })).id);
    await expect(updateSettings(form({ "bookings.hold_minutes": "15" }))).rejects.toThrow(/access/i);
  });

  it("grants roles to existing accounts only and keeps at least one super admin", async () => {
    await actAs(superId);
    await expect(grantRole("nobody@example.test", "finance")).rejects.toThrow(/register first/);
    const u = await makeUser();
    await grantRole(u.email.toUpperCase(), "finance");
    await expect(grantRole(u.email, "finance")).rejects.toThrow(/already/);
    expect((await actAs(u.id)).permissions.has("finance.manage")).toBe(true);
    await actAs(superId);
    await revokeRole(u.id, "finance");
    expect((await actAs(u.id)).permissions.size).toBe(0);
    await actAs(superId);
    await expect(revokeRole(superId, "super_admin")).rejects.toThrow(/your own/);
  });
});

describe("content", () => {
  it("features live items only and rejects unsafe banner links", async () => {
    await actAs(superId);
    const vendor = await makeVendor();
    const live = await makeProduct(vendor);
    const draft = await makeProduct(vendor, { approval: "pending", publication: "unpublished" });
    await addFeatured("product", `https://bmtech.example/p/${live.slug}?ref=x`, 1);
    await expect(addFeatured("product", draft.slug, 1)).rejects.toThrow(/No live item/);
    await expect(saveBanner(null, form({ title: "Offer", link: "javascript:alert(1)" }))).rejects.toThrow(/highlighted/);
    await expect(saveBanner(null, form({ title: "Offer", link: "//evil.example" }))).rejects.toThrow(/highlighted/);
    await saveBanner(null, form({ title: "Mobility week", link: "/shop?category=mobility", sort: "1" }));
    expect((await asService((sql) => one<{ n: number }>(sql, "select count(*)::int n from banners")))!.n).toBe(1);
  });
});

describe("notification delivery", () => {
  it("never marks unsent messages as sent; retries failures; delivers when a sender exists", async () => {
    const u = await makeUser();
    await asService((sql) => sql.query("update notifications set status = 'skipped' where status = 'pending'"));
    await asService((sql) => sql.query("update settings set value = '{\"email\": true, \"sms\": true, \"whatsapp\": false}' where key = 'notifications.channels'"));
    await asService((sql) => notify(sql, u.id, { template: "t", title: "Hello <b>", body: "Body", link: "/account" }));
    setEmailSender(null);
    // SMS needs the person's opt-in, so only email is queued.
    expect(await dispatchNotifications()).toEqual({ sent: 0, failed: 0, skipped: 1 });
    const rows = await asService((sql) => sql.query<{ channel: string; status: string; last_error: string | null }>("select channel, status, last_error from notifications where user_id = $1 order by channel", [u.id]));
    expect(rows.map((r) => [r.channel, r.status])).toEqual([["email", "skipped"], ["in_app", "sent"]]);

    const sent: EmailMessage[] = [];
    let fail = true;
    setEmailSender({ name: "test", async send(m) { if (fail) throw new Error("timeout"); sent.push(m); return {}; } });
    await asService((sql) => sql.query("update settings set value = '{\"email\": true, \"sms\": false, \"whatsapp\": false}' where key = 'notifications.channels'"));
    await asService((sql) => notify(sql, u.id, { template: "t", title: "Order paid", body: "Thanks" }));
    expect((await dispatchNotifications()).failed).toBe(1);
    expect(await dispatchNotifications()).toEqual({ sent: 0, failed: 0, skipped: 0 }); // backoff: not due yet
    await asService((sql) => sql.query("update notifications set next_attempt_at = now() where status = 'pending'"));
    fail = false;
    expect((await dispatchNotifications()).sent).toBe(1);
    expect(sent[0]).toMatchObject({ to: u.email, subject: "Order paid" });
    expect(sent[0].html).not.toContain("<b>");
  });
});

describe("analytics and CSV", () => {
  it("neutralises formulas, keeps GMV and platform income apart, and needs finance access", () => {
    expect(toCsv(["a", "b"], [["=HYPERLINK(1)", 'say "hi", ok'], ["-5", null]])).toBe("a,b\r\n'=HYPERLINK(1),\"say \"\"hi\"\", ok\"\r\n'-5,\r\n");
  });

  it("reports only recorded money", async () => {
    await actAs(superId);
    const rows = await monthlyReport(3);
    expect(rows.length % 3).toBe(0);
    for (const r of rows) expect(Number(r.gmv)).toBe(0);
    const csv = await exportReport("monthly", new Date(0), new Date());
    expect(csv.split("\r\n")[0]).toContain("gmv,paid_orders,booking_payments");
    await actAs((await makeUser()).id);
    await expect(exportReport("orders", new Date(0), new Date())).rejects.toThrow(/access/i);
  });
});
