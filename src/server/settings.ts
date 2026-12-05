import "server-only";
import type { Sql } from "@/server/db";

export interface SettingTypes {
  "market.default_currency": string;
  "subscriptions.grace_days": number;
  "subscriptions.reminder_days": number;
  "orders.payment_window_minutes": number;
  "bookings.hold_minutes": number;
  "payouts.hold_days_after_delivery": number;
  "payouts.hold_days_after_service": number;
  "quotes.document_retention_days": number;
  "notifications.channels": { email: boolean; sms: boolean; whatsapp: boolean };
  "verification.vendor_documents": { individual: string[]; business: string[] };
  "notifications.max_per_hour": number;
  "payments.split_enabled": boolean;
  "reviews.moderation": "pre" | "post";
  "reviews.window_days": number;
  "reviews.show_on_profiles": boolean;
  "bookings.reschedule_min_hours": number;
  "bookings.reschedule_max": number;
  "bookings.reschedule_response_hours": number;
  "payments.controlled_settlement_approved": boolean;
  "payments.routes": Partial<Record<"order_fixed" | "order_quote" | "booking", "split" | "controlled">>;
  "payouts.live_enabled": boolean;
  "payouts.frequency": "daily" | "weekly";
  "payouts.weekday": number;
  "payouts.min_minor": number;
  "notifications.whatsapp_templates": Record<string, { name: string; language: string }>;
  "notifications.sms_sender_id": string;
  "subscriptions.providers_required": boolean;
  "subscriptions.renew_window_days": number;
  "fx.provider": string;
  "fx.pairs": string[];
  "fx.margin_bps": number;
  "fx.max_age_hours": number;
  "fx.fallback": "last_known" | "block";
  "currency.display": string;
  "currency.checkout": string;
  "currency.processing": string;
  "currency.settlement": string;
  "support.max_open_per_customer": number;
  "support.first_response_hours": number;
}
export type SettingKey = keyof SettingTypes;

export async function getSetting<K extends SettingKey>(sql: Sql, key: K): Promise<SettingTypes[K]> {
  const rows = await sql.query<{ value: SettingTypes[K] }>("select value from settings where key = $1", [key]);
  if (!rows[0]) throw new Error(`Missing setting ${key}; run the reference seed.`);
  return rows[0].value;
}
