import "server-only";
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { asService } from "@/server/db";
import { isCategory, type Category, CATEGORIES } from "./templates";

/** Unsubscribe links are signed with a key derived from FILE_ENCRYPTION_KEY, so no extra secret is needed. */
function key(): Buffer {
  const raw = process.env.FILE_ENCRYPTION_KEY;
  if (!raw) throw new Error("FILE_ENCRYPTION_KEY is not set.");
  return Buffer.from(hkdfSync("sha256", Buffer.from(raw, "base64"), Buffer.alloc(0), "bmtech-unsubscribe-v1", 32));
}

const sign = (payload: string) => createHmac("sha256", key()).update(payload).digest("base64url");

export function unsubscribeToken(userId: string, category: Category): string {
  const payload = Buffer.from(`${userId}.${category}`).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function readUnsubscribeToken(token: string): { userId: string; category: Category } | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [userId, category] = Buffer.from(payload, "base64url").toString().split(".");
  return userId && category && isCategory(category) ? { userId, category } : null;
}

/** Turn off email for one category. Required categories (security, payouts) can't be switched off. */
export async function unsubscribe(token: string): Promise<{ ok: boolean; label?: string }> {
  const t = readUnsubscribeToken(token);
  if (!t || CATEGORIES[t.category].required) return { ok: false };
  await asService((sql) => sql.query(
    `insert into notification_preferences (user_id, category, channel, enabled) values ($1, $2, 'email', false)
     on conflict (user_id, category, channel) do update set enabled = false, updated_at = now()`, [t.userId, t.category]));
  return { ok: true, label: CATEGORIES[t.category].label };
}
