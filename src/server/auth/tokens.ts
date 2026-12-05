import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { asService, one, type Sql } from "@/server/db";
import { UserError } from "@/server/errors";
import { notify } from "@/server/notifications/notify";
import { audit } from "@/server/audit";
import { hashPassword, PASSWORD_MIN } from "./password";

type Purpose = "password_reset" | "email_verify";
const LIFETIME_MIN: Record<Purpose, number> = { password_reset: 30, email_verify: 48 * 60 };
const digest = (t: string) => createHash("sha256").update(t).digest("hex");

/** New single-use token; earlier unused tokens of the same purpose stop working. */
async function issue(sql: Sql, userId: string, purpose: Purpose): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await sql.query("update auth_tokens set used_at = now() where user_id = $1 and purpose = $2 and used_at is null", [userId, purpose]);
  await sql.query(
    "insert into auth_tokens (user_id, purpose, token_hash, expires_at) values ($1, $2, $3, now() + make_interval(mins => $4))",
    [userId, purpose, digest(token), LIFETIME_MIN[purpose]],
  );
  return token;
}

/** Marks the token used and returns its user, or null if unknown, used or expired. */
async function consume(sql: Sql, token: string, purpose: Purpose): Promise<string | null> {
  const row = await one<{ user_id: string }>(sql,
    `update auth_tokens set used_at = now() where token_hash = $1 and purpose = $2 and used_at is null and expires_at > now()
     returning user_id`, [digest(token), purpose]);
  return row?.user_id ?? null;
}

export async function sendVerificationEmail(sql: Sql, userId: string): Promise<void> {
  const token = await issue(sql, userId, "email_verify");
  await notify(sql, userId, {
    template: "auth.verify_email", title: "Confirm your email address",
    body: "Confirm this is your email so we can reach you about orders, bookings and your account. The link works for 48 hours.",
    link: `/verify-email?t=${token}`, only: ["email"], sensitive: true,
  });
}

/** Always succeeds from the caller's point of view, so it can't be used to discover which emails have accounts. */
export async function requestPasswordReset(email: string): Promise<void> {
  await asService(async (sql) => {
    const user = await one<{ id: string }>(sql, "select id from users where email = $1 and status = 'active'", [email.trim().toLowerCase()]);
    if (!user) return;
    const token = await issue(sql, user.id, "password_reset");
    await notify(sql, user.id, {
      template: "auth.password_reset", title: "Reset your BMTech password",
      body: "Someone asked to reset the password for this account. If it was you, use the link within 30 minutes. If not, ignore this email; your password stays the same.",
      link: `/reset-password?t=${token}`, only: ["email"], sensitive: true,
    });
  });
}

export const resetSchema = z.object({
  token: z.string().min(20).max(100),
  password: z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`).max(200),
});

/** Sets the new password and signs the account out everywhere. */
export async function resetPassword(input: z.infer<typeof resetSchema>): Promise<string> {
  const hash = await hashPassword(input.password);
  return asService(async (sql) => {
    const userId = await consume(sql, input.token, "password_reset");
    if (!userId) throw new UserError("This reset link has expired or was already used. Ask for a new one.");
    await sql.query("update users set password_hash = $2 where id = $1", [userId, hash]);
    await sql.query("delete from sessions where user_id = $1", [userId]);
    // Proves control of the mailbox too.
    await sql.query("update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1", [userId]);
    await audit(sql, { actorId: userId, actorKind: "user", action: "auth.password_reset", targetType: "user", targetId: userId });
    await notify(sql, userId, {
      template: "auth.password_changed", title: "Your password was changed",
      body: "Your BMTech password was just changed and other devices were signed out. If this wasn't you, contact BMTech support now.",
      only: ["in_app", "email"],
    });
    return userId;
  });
}

export async function verifyEmail(token: string): Promise<boolean> {
  return asService(async (sql) => {
    const userId = await consume(sql, token, "email_verify");
    if (!userId) return false;
    await sql.query("update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1", [userId]);
    return true;
  });
}
