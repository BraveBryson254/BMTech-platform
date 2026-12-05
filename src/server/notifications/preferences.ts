import "server-only";
import { asService, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { getSetting } from "@/server/settings";
import { CATEGORIES, CATEGORY_KEYS, type Category } from "./templates";

type PhoneChannel = "sms" | "whatsapp";
export interface PreferenceView {
  channels: { email: boolean; sms: boolean; whatsapp: boolean };
  phone: string | null;
  consent: Record<PhoneChannel, boolean>;
  rows: { category: Category; label: string; hint: string; required: boolean; email: boolean; sms: boolean; whatsapp: boolean }[];
}

export async function preferencesFor(userId: string): Promise<PreferenceView> {
  return asService(async (sql) => {
    const channels = await getSetting(sql, "notifications.channels");
    const user = await one<{ phone: string | null }>(sql, "select phone from users where id = $1", [userId]);
    const prefs = await sql.query<{ category: string; channel: string; enabled: boolean }>(
      "select category, channel, enabled from notification_preferences where user_id = $1", [userId]);
    const consents = await sql.query<{ channel: PhoneChannel }>(
      "select channel from channel_consents where user_id = $1 and withdrawn_at is null", [userId]);
    const pref = (c: string, ch: string, dflt: boolean) => prefs.find((p) => p.category === c && p.channel === ch)?.enabled ?? dflt;
    return {
      channels,
      phone: user?.phone ?? null,
      consent: { sms: consents.some((c) => c.channel === "sms"), whatsapp: consents.some((c) => c.channel === "whatsapp") },
      rows: CATEGORY_KEYS.filter((k) => k !== "admin").map((k) => ({
        category: k, ...CATEGORIES[k],
        email: CATEGORIES[k].required || pref(k, "email", true), sms: pref(k, "sms", false), whatsapp: pref(k, "whatsapp", false),
      })),
    };
  });
}

/** Saves the whole grid from a form: checkbox `<category>:<channel>` present = on. Required email can't be turned off. */
export async function savePreferences(userId: string, data: FormData): Promise<void> {
  await asService(async (sql) => {
    for (const k of CATEGORY_KEYS) {
      for (const ch of ["email", "sms", "whatsapp"] as const) {
        const enabled = (ch === "email" && CATEGORIES[k].required) || data.get(`${k}:${ch}`) === "on";
        await sql.query(
          `insert into notification_preferences (user_id, category, channel, enabled) values ($1, $2, $3, $4)
           on conflict (user_id, category, channel) do update set enabled = excluded.enabled, updated_at = now()`,
          [userId, k, ch, enabled]);
      }
    }
  });
}

/** Opt in or out of SMS/WhatsApp for the phone number on the account. The record of consent is kept on withdrawal. */
export async function setChannelConsent(userId: string, channel: PhoneChannel, granted: boolean, source: string): Promise<void> {
  await asService(async (sql) => {
    if (!granted) {
      await sql.query("update channel_consents set withdrawn_at = now() where user_id = $1 and channel = $2 and withdrawn_at is null", [userId, channel]);
      return;
    }
    const user = await one<{ phone: string | null }>(sql, "select phone from users where id = $1", [userId]);
    if (!user?.phone) throw new UserError("Add a phone number to your profile first.");
    await sql.query(
      `insert into channel_consents (user_id, channel, phone, source) values ($1, $2, $3, $4)
       on conflict (user_id, channel) do update set phone = excluded.phone, source = excluded.source, granted_at = now(), withdrawn_at = null`,
      [userId, channel, user.phone, source]);
  });
}
