import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asService, one } from "@/server/db";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { requestPasswordReset, resetPassword, sendVerificationEmail, verifyEmail } from "@/server/auth/tokens";
import { dispatchNotifications } from "@/server/notifications/dispatch";
import { setEmailSender, type EmailMessage } from "@/server/notifications/email";
import { notify } from "@/server/notifications/notify";
import { africasTalking, setPhoneSender, whatsappCloud, type PhoneMessage } from "@/server/notifications/phone";
import { savePreferences, setChannelConsent } from "@/server/notifications/preferences";
import { readUnsubscribeToken, unsubscribe, unsubscribeToken } from "@/server/notifications/unsubscribe";
import { form } from "../helpers/files";
import { makeUser } from "../helpers/fixtures";

const channels = (v: object) => asService((sql) => sql.query("update settings set value = $1 where key = 'notifications.channels'", [JSON.stringify(v)]));
const rowsFor = (userId: string) => asService((sql) => sql.query<{ channel: string; template: string; status: string; body: string; link: string | null; last_error: string | null }>(
  "select channel, template, status, body, link, last_error from notifications where user_id = $1 order by created_at, channel <> 'in_app', channel", [userId]));
const clearQueue = () => asService((sql) => sql.query("update notifications set status = 'skipped' where status = 'pending'"));

let emails: EmailMessage[];
beforeEach(async () => {
  emails = [];
  setEmailSender({ name: "test", async send(m) { emails.push(m); return { id: "em_1" }; } });
  await clearQueue();
});
afterEach(async () => {
  setEmailSender(undefined); setPhoneSender("sms", undefined); setPhoneSender("whatsapp", undefined);
  await channels({ email: true, sms: false, whatsapp: false });
});

const tokenFrom = (m: EmailMessage, path: string) => new URL(m.text.match(new RegExp(`https?://\\S+${path}\\?t=\\S+`))![0]).searchParams.get("t")!;

describe("password reset", () => {
  it("emails a single-use link, never in-app, erases it after sending, and signs out other sessions", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://bmtech.example";
    const u = await makeUser();
    await asService((sql) => sql.query("insert into sessions (user_id, token_hash, expires_at) values ($1, 'h1', now() + interval '1 day')", [u.id]));
    await requestPasswordReset(`  ${u.email.toUpperCase()} `);
    await requestPasswordReset("nobody@example.test"); // same outcome for unknown emails, nothing queued
    await dispatchNotifications();
    expect(emails).toHaveLength(1);
    const token = tokenFrom(emails[0], "/reset-password");
    const rows = await rowsFor(u.id);
    expect(rows.map((r) => r.channel)).toEqual(["email"]);
    expect(rows[0]).toMatchObject({ status: "sent", body: "[removed after delivery]", link: null });

    const userId = await resetPassword({ token, password: "a new long passphrase" });
    expect(userId).toBe(u.id);
    const after = await asService((sql) => one<{ password_hash: string; email_verified_at: Date | null; sessions: number }>(sql,
      "select password_hash, email_verified_at, (select count(*)::int from sessions where user_id = u.id) sessions from users u where id = $1", [u.id]));
    expect(await verifyPassword("a new long passphrase", after!.password_hash)).toBe(true);
    expect(after!.sessions).toBe(0);
    expect(after!.email_verified_at).not.toBeNull();
    await expect(resetPassword({ token, password: "another long passphrase" })).rejects.toThrow(/expired or was already used/);
  });

  it("rejects expired links and links replaced by a newer request", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://bmtech.example";
    const u = await makeUser();
    const hash = await hashPassword("original passphrase");
    await asService((sql) => sql.query("update users set password_hash = $2 where id = $1", [u.id, hash]));
    await requestPasswordReset(u.email);
    await requestPasswordReset(u.email);
    await dispatchNotifications();
    const [first, second] = emails.map((m) => tokenFrom(m, "/reset-password"));
    await expect(resetPassword({ token: first, password: "a new long passphrase" })).rejects.toThrow();
    await asService((sql) => sql.query("update auth_tokens set expires_at = now() - interval '1 minute' where user_id = $1", [u.id]));
    await expect(resetPassword({ token: second, password: "a new long passphrase" })).rejects.toThrow();
  });
});

describe("email verification", () => {
  it("confirms once with the emailed token", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://bmtech.example";
    const u = await makeUser();
    await asService((sql) => sendVerificationEmail(sql, u.id));
    await dispatchNotifications();
    const token = tokenFrom(emails[0], "/verify-email");
    expect(await verifyEmail("not-a-real-token-value-xxxxxx")).toBe(false);
    expect(await verifyEmail(token)).toBe(true);
    expect(await verifyEmail(token)).toBe(false);
    const row = await asService((sql) => one<{ email_verified_at: Date | null }>(sql, "select email_verified_at from users where id = $1", [u.id]));
    expect(row!.email_verified_at).not.toBeNull();
  });
});

describe("channels, preferences and consent", () => {
  it("texts only people who opted in, follows per-topic choices, and keeps security email on", async () => {
    await channels({ email: true, sms: true, whatsapp: true });
    const yes = await makeUser(); const no = await makeUser();
    await asService((sql) => sql.query("update users set phone = '+254700000001' where id = any($1::uuid[])", [[yes.id, no.id]]));
    await setChannelConsent(yes.id, "sms", true, "test");
    await expect(setChannelConsent((await makeUser()).id, "sms", true, "test")).rejects.toThrow(/phone number/);
    // "yes" turns off order emails and tries to turn off security email.
    await savePreferences(yes.id, form({ "orders:sms": "on", "bookings:email": "on" }));

    await asService((sql) => notify(sql, [yes.id, no.id], { template: "order.paid", title: "Order paid", body: "Thanks" }));
    await asService((sql) => notify(sql, [yes.id], { template: "auth.password_changed", title: "Password changed", body: "…" }));
    const y = (await rowsFor(yes.id)).map((r) => `${r.template}:${r.channel}`);
    expect(y).toEqual(["order.paid:in_app", "order.paid:sms", "auth.password_changed:in_app", "auth.password_changed:email"]);
    expect((await rowsFor(no.id)).map((r) => r.channel)).toEqual(["in_app", "email"]);

    // Withdrawing consent stops texts; the record is kept.
    await setChannelConsent(yes.id, "sms", false, "test");
    await asService((sql) => notify(sql, [yes.id], { template: "order.shipped", title: "Shipped", body: "On its way" }));
    expect((await rowsFor(yes.id)).filter((r) => r.template === "order.shipped").map((r) => r.channel)).toEqual(["in_app"]);
    const consent = await asService((sql) => one<{ withdrawn_at: Date | null }>(sql, "select withdrawn_at from channel_consents where user_id = $1", [yes.id]));
    expect(consent!.withdrawn_at).not.toBeNull();
  });

  it("sends the same event once per person and channel", async () => {
    const u = await makeUser();
    for (let i = 0; i < 3; i++) await asService((sql) => notify(sql, u.id, { template: "order.paid", title: "Paid", body: "x", dedupeKey: "order.paid:123" }));
    expect((await rowsFor(u.id)).map((r) => r.channel)).toEqual(["in_app", "email"]);
  });

  it("unsubscribe links are signed, switch off one topic, and can't switch off required topics", async () => {
    const u = await makeUser();
    const t = unsubscribeToken(u.id, "quotes");
    expect(readUnsubscribeToken(t)).toEqual({ userId: u.id, category: "quotes" });
    expect(readUnsubscribeToken(t.slice(0, -2) + "xx")).toBeNull();
    expect((await unsubscribe(unsubscribeToken(u.id, "security"))).ok).toBe(false);
    expect((await unsubscribe(t)).ok).toBe(true);
    await asService((sql) => notify(sql, u.id, { template: "quote.received", title: "New quote", body: "x" }));
    await asService((sql) => notify(sql, u.id, { template: "order.paid", title: "Paid", body: "x" }));
    expect((await rowsFor(u.id)).map((r) => `${r.template}:${r.channel}`)).toEqual(["quote.received:in_app", "order.paid:in_app", "order.paid:email"]);
  });

  it("holds messages past the hourly cap instead of dropping them", async () => {
    const u = await makeUser();
    await asService((sql) => sql.query("update settings set value = '2' where key = 'notifications.max_per_hour'"));
    for (let i = 0; i < 3; i++) await asService((sql) => notify(sql, u.id, { template: "order.paid", title: `Paid ${i}`, body: "x" }));
    expect(await dispatchNotifications()).toEqual({ sent: 2, failed: 0, skipped: 0 });
    const waiting = (await rowsFor(u.id)).filter((r) => r.channel === "email" && r.status === "pending");
    expect(waiting).toHaveLength(1);
    expect(waiting[0].last_error).toMatch(/Hourly limit/);
    await asService((sql) => sql.query("update settings set value = '20' where key = 'notifications.max_per_hour'"));
  });

  it("WhatsApp needs an approved template; SMS and WhatsApp go to the consented number", async () => {
    await channels({ email: false, sms: true, whatsapp: true });
    const u = await makeUser();
    await asService((sql) => sql.query("update users set phone = '+254711222333' where id = $1", [u.id]));
    await setChannelConsent(u.id, "sms", true, "test");
    await setChannelConsent(u.id, "whatsapp", true, "test");
    await savePreferences(u.id, form({ "bookings:sms": "on", "bookings:whatsapp": "on" }));
    const sent: { ch: string; m: PhoneMessage }[] = [];
    setPhoneSender("sms", { name: "fake", async send(m) { sent.push({ ch: "sms", m }); return { id: "ATXid_1" }; } });
    setPhoneSender("whatsapp", { name: "fake", async send(m) { sent.push({ ch: "wa", m }); return { id: "wamid.1" }; } });
    await asService((sql) => notify(sql, u.id, { template: "booking.paid", title: "Booking confirmed", body: "See you soon" }));
    await dispatchNotifications();
    expect(sent.map((s) => s.ch)).toEqual(["sms"]);
    expect(sent[0].m).toMatchObject({ to: "+254711222333", text: "Booking confirmed: See you soon" });
    expect((await rowsFor(u.id)).find((r) => r.channel === "whatsapp")!.last_error).toMatch(/No approved WhatsApp template/);

    await asService((sql) => sql.query(`update settings set value = '{"booking.paid": {"name": "booking_update", "language": "en"}}' where key = 'notifications.whatsapp_templates'`));
    await asService((sql) => notify(sql, u.id, { template: "booking.paid", title: "Booking confirmed", body: "Again" }));
    await dispatchNotifications();
    expect(sent.find((s) => s.ch === "wa")).toMatchObject({ ch: "wa", m: { to: "+254711222333", template: { name: "booking_update", language: "en", params: ["Booking confirmed", "Again"] } } });
    await asService((sql) => sql.query("update settings set value = '{}' where key = 'notifications.whatsapp_templates'"));
  });
});

describe("provider adapters", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("Africa's Talking: form-encoded request; non-accepted recipient status is a failure", async () => {
    const calls: [string, RequestInit][] = [];
    let statusCode = 101;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(JSON.stringify({ SMSMessageData: { Recipients: [{ status: statusCode === 101 ? "Success" : "InvalidPhoneNumber", statusCode, messageId: "ATXid_9" }] } }), { status: 201 });
    });
    const at = africasTalking("sandbox", "key123", "BMTECH");
    expect(await at.send({ to: "+254700000001", text: "Hi" })).toEqual({ id: "ATXid_9" });
    expect(calls[0][0]).toBe("https://api.sandbox.africastalking.com/version1/messaging");
    expect((calls[0][1].headers as Record<string, string>).apiKey).toBe("key123");
    expect(Object.fromEntries(calls[0][1].body as URLSearchParams)).toEqual({ username: "sandbox", to: "+254700000001", message: "Hi", from: "BMTECH" });
    statusCode = 403;
    await expect(at.send({ to: "+254700000001", text: "Hi" })).rejects.toThrow(/InvalidPhoneNumber/);
  });

  it("WhatsApp Cloud: template message to the number without +", async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return new Response(JSON.stringify({ messages: [{ id: "wamid.X" }] }), { status: 200 });
    });
    const wa = whatsappCloud("123", "tok");
    expect(await wa.send({ to: "+254700000001", text: "x", template: { name: "t", language: "en", params: ["a"] } })).toEqual({ id: "wamid.X" });
    expect(body).toMatchObject({ messaging_product: "whatsapp", to: "254700000001", type: "template", template: { name: "t", language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: "a" }] }] } });
    await expect(wa.send({ to: "+254700000001", text: "x" })).rejects.toThrow(/approved template/);
  });
});
