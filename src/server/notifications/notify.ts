import "server-only";
import type { Sql } from "@/server/db";
import { getSetting } from "@/server/settings";
import { CATEGORIES, categoryOf } from "./templates";

export type Channel = "in_app" | "email" | "sms" | "whatsapp";

export interface Message {
  template: string;
  title: string;
  body: string;
  link?: string;
  /** Same key for the same user and channel is sent once (e.g. "order.paid:<order id>"). */
  dedupeKey?: string;
  /** Restrict channels (password reset: email only). */
  only?: Channel[];
  /** Body and link are erased once delivered (contains a one-time token). */
  sensitive?: boolean;
}

/**
 * Queue a notification inside the caller's transaction (outbox pattern). A background job delivers outbound ones,
 * so a slow provider never blocks checkout. Channels per person = enabled globally ∧ their preference for the
 * category ∧ (for SMS/WhatsApp) a recorded opt-in with a phone number.
 */
export async function notify(sql: Sql, userIds: string | string[], msg: Message): Promise<void> {
  const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])];
  if (ids.length === 0) return;
  const category = categoryOf(msg.template);
  const required = CATEGORIES[category].required;
  const global = await getSetting(sql, "notifications.channels");
  const allowed = (c: Channel) => !msg.only || msg.only.includes(c);

  if (allowed("in_app") && !msg.sensitive) await insert(sql, ids, "in_app", category, msg, null);
  for (const channel of ["email", "sms", "whatsapp"] as const) {
    if (!global[channel] || !allowed(channel)) continue;
    // Who gets it: preference row if any, else default (email on, phone channels off).
    const rows = await sql.query<{ id: string; address: string | null }>(
      `select u.id, ${channel === "email" ? "null::text" : "c.phone"} address
         from users u
         left join notification_preferences p on p.user_id = u.id and p.category = $2 and p.channel = $3
         ${channel === "email" ? "" : "join channel_consents c on c.user_id = u.id and c.channel = $3 and c.withdrawn_at is null"}
        where u.id = any($1::uuid[]) and u.status = 'active'
          and ($4 or coalesce(p.enabled, $3 = 'email'))`,
      [ids, category, channel, required && channel === "email"],
    );
    for (const r of rows) await insert(sql, [r.id], channel, category, msg, r.address);
  }
}

async function insert(sql: Sql, ids: string[], channel: Channel, category: string, msg: Message, address: string | null) {
  await sql.query(
    `insert into notifications (user_id, channel, category, template, title, body, link, dedupe_key, sensitive, to_address, status, sent_at)
     select unnest($1::uuid[]), $2, $3, $4, $5, $6, $7, $8, $9, $10,
            case when $2 = 'in_app' then 'sent' else 'pending' end, case when $2 = 'in_app' then now() end
     on conflict (user_id, channel, dedupe_key) where dedupe_key is not null do nothing`,
    [ids, channel, category, msg.template, msg.title, msg.body, msg.link ?? null, msg.dedupeKey ?? null, msg.sensitive ?? false, address],
  );
}

/** Everyone holding an admin permission: used for operational alerts. */
export async function adminsWith(sql: Sql, permission: string): Promise<string[]> {
  const rows = await sql.query<{ user_id: string }>(
    `select distinct ar.user_id from admin_roles ar join role_permissions rp on rp.role_code = ar.role_code
     join users u on u.id = ar.user_id and u.status = 'active' where rp.permission_code = $1`,
    [permission],
  );
  return rows.map((r) => r.user_id);
}

export async function vendorMembers(sql: Sql, vendorId: string): Promise<string[]> {
  return (await sql.query<{ user_id: string }>("select user_id from vendor_members where vendor_id = $1", [vendorId])).map((r) => r.user_id);
}

export async function providerMembers(sql: Sql, providerId: string): Promise<string[]> {
  return (await sql.query<{ user_id: string }>("select user_id from provider_members where provider_id = $1", [providerId])).map(
    (r) => r.user_id,
  );
}
