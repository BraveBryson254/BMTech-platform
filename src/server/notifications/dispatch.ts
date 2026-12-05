import "server-only";
import { asService } from "@/server/db";
import { getSetting } from "@/server/settings";
import { emailSender } from "./email";
import { phoneSender } from "./phone";
import { CATEGORIES, type Category } from "./templates";
import { unsubscribeToken } from "./unsubscribe";

const BATCH = 50;
const MAX_ATTEMPTS = 5;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const site = () => process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "";

function renderEmail(title: string, body: string, link: string | null, unsubscribeUrl: string | null) {
  const url = link && site() ? `${site()}${link}` : null;
  const foot = unsubscribeUrl ? `\n\nStop these emails: ${unsubscribeUrl}` : "";
  return {
    text: `${body}${url ? `\n\n${url}` : ""}\n\nBMTech${foot}`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;line-height:1.5"><h1 style="font-size:18px">${esc(title)}</h1><p>${esc(body).replace(/\n/g, "<br>")}</p>${url ? `<p><a href="${esc(url)}">Open in BMTech</a></p>` : ""}<p style="color:#666;font-size:13px">BMTech${unsubscribeUrl ? ` · <a href="${esc(unsubscribeUrl)}" style="color:#666">Stop these emails</a>` : ""}</p></div>`,
  };
}

type Row = {
  id: string; user_id: string; channel: "email" | "sms" | "whatsapp"; category: Category; template: string; title: string; body: string;
  link: string | null; email: string; to_address: string | null; attempts: number; user_status: string; sensitive: boolean; created_at: Date;
};
type Outcome = { status: "sent" | "failed" | "skipped" | "pending"; error: string | null; providerId?: string; deferMinutes?: number };

/**
 * Deliver pending outbound notifications. Rows are claimed with SKIP LOCKED so parallel runs never send twice.
 * A channel with no configured provider (or no approved WhatsApp template) is marked `skipped` with the reason:
 * nothing is reported as sent unless the provider accepted it. Failures retry with backoff (1, 4, 9, 16 minutes)
 * and become `failed` after five attempts. One person gets at most `notifications.max_per_hour` per channel; extras wait.
 */
export async function dispatchNotifications(): Promise<{ sent: number; failed: number; skipped: number }> {
  const out = { sent: 0, failed: 0, skipped: 0 };
  const { rows, cap, waTemplates, smsFrom } = await asService(async (sql) => ({
    rows: await sql.query<Row>(
      `update notifications n set attempts = n.attempts + 1, next_attempt_at = now() + make_interval(mins => power(n.attempts + 1, 2)::int)
        from users u where u.id = n.user_id and n.id in (
          select id from notifications where status = 'pending' and (next_attempt_at is null or next_attempt_at <= now())
           order by created_at limit ${BATCH} for update skip locked)
        returning n.id, n.user_id, n.channel, n.category, n.template, n.title, n.body, n.link, u.email::text email, n.to_address,
                  n.attempts, u.status user_status, n.sensitive, n.created_at`),
    cap: await getSetting(sql, "notifications.max_per_hour"),
    waTemplates: await getSetting(sql, "notifications.whatsapp_templates"),
    smsFrom: await getSetting(sql, "notifications.sms_sender_id"),
  }));

  // UPDATE … RETURNING has no guaranteed order; send oldest first.
  rows.sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at));
  for (const n of rows) {
    const o = await deliver(n, cap, waTemplates, smsFrom);
    await asService((sql) => sql.query(
      `update notifications set status = $2, last_error = $3, provider_message_id = coalesce($4, provider_message_id),
              sent_at = case when $2 = 'sent' then now() end,
              attempts = attempts - $5::int, next_attempt_at = case when $5::int = 1 then now() + make_interval(mins => $6) else next_attempt_at end,
              body = case when sensitive and $2 in ('sent', 'failed', 'skipped') then '[removed after delivery]' else body end,
              link = case when sensitive and $2 in ('sent', 'failed', 'skipped') then null else link end
        where id = $1`,
      [n.id, o.status, o.error, o.providerId ?? null, o.deferMinutes ? 1 : 0, o.deferMinutes ?? 0]));
    if (o.status === "sent") out.sent++; else if (o.status === "skipped") out.skipped++; else if (!o.deferMinutes) out.failed++;
  }
  return out;
}

async function deliver(n: Row, cap: number, waTemplates: Record<string, { name: string; language: string }>, smsFrom: string): Promise<Outcome> {
  if (n.user_status !== "active") return { status: "skipped", error: "Account not active" };
  const recent = await asService((sql) => sql.query<{ c: number }>(
    "select count(*)::int c from notifications where user_id = $1 and channel = $2 and status = 'sent' and sent_at > now() - interval '1 hour'",
    [n.user_id, n.channel]));
  if (recent[0].c >= cap) return { status: "pending", error: "Hourly limit reached; waiting", deferMinutes: 15 };

  const url = n.link && site() ? `${site()}${n.link}` : "";
  try {
    if (n.channel === "email") {
      const sender = emailSender();
      if (!sender) return { status: "skipped", error: "No email provider configured (RESEND_API_KEY, EMAIL_FROM)" };
      const unsub = !CATEGORIES[n.category].required && site() ? `${site()}/notifications/unsubscribe?t=${unsubscribeToken(n.user_id, n.category)}` : null;
      const r = await sender.send({
        to: n.email, subject: n.title, ...renderEmail(n.title, n.body, n.link, unsub),
        headers: unsub ? { "List-Unsubscribe": `<${unsub.replace("/notifications/", "/api/notifications/")}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined,
      });
      return { status: "sent", error: null, providerId: r.id };
    }
    if (!n.to_address) return { status: "skipped", error: "No phone number with consent" };
    const sender = phoneSender(n.channel, smsFrom);
    if (!sender) return { status: "skipped", error: `No ${n.channel} provider configured` };
    if (n.channel === "whatsapp") {
      const t = waTemplates[n.template] ?? waTemplates["*"];
      if (!t) return { status: "skipped", error: `No approved WhatsApp template for ${n.template}` };
      const r = await sender.send({ to: n.to_address, text: n.body, template: { ...t, params: [n.title, n.body, url].filter(Boolean).map((p) => p.slice(0, 1000)) } });
      return { status: "sent", error: null, providerId: r.id };
    }
    const r = await sender.send({ to: n.to_address, text: `${n.title}: ${n.body}${url ? ` ${url}` : ""}`.slice(0, 459) });
    return { status: "sent", error: null, providerId: r.id };
  } catch (err) {
    return { status: n.attempts >= MAX_ATTEMPTS ? "failed" : "pending", error: String(err instanceof Error ? err.message : err).slice(0, 500) };
  }
}
