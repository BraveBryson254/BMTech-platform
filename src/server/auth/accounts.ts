import "server-only";
import { z } from "zod";
import { asService, one } from "@/server/db";
import { pgCode, PG } from "@/server/db/types";
import { UserError } from "@/server/errors";
import { notify } from "@/server/notifications/notify";
import { email, phone, text } from "@/server/validation";
import { sendVerificationEmail } from "./tokens";
import { burnPasswordCheck, hashPassword, PASSWORD_MIN, verifyPassword } from "./password";

export const registerSchema = z.object({
  fullName: text(2, 120, "Your name"),
  email,
  phone: phone.optional().or(z.literal("").transform(() => undefined)),
  password: z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`).max(200),
});

export async function createAccount(input: z.infer<typeof registerSchema>): Promise<string> {
  const hash = await hashPassword(input.password);
  try {
    return await asService(async (sql) => {
      const user = await one<{ id: string }>(
        sql,
        "insert into users (email, phone, full_name, password_hash) values ($1, $2, $3, $4) returning id",
        [input.email, input.phone ?? null, input.fullName, hash],
      );
      await sql.query("insert into customer_profiles (user_id) values ($1)", [user!.id]);
      await notify(sql, user!.id, {
        template: "account.welcome",
        title: "Welcome to BMTech",
        body: "Your account is ready. You can shop, book services and request quotations.",
        link: "/account",
      });
      await sendVerificationEmail(sql, user!.id);
      return user!.id;
    });
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) {
      throw new UserError("An account with this email already exists.", { email: "Already registered. Try signing in." });
    }
    throw err;
  }
}

/** Returns the user id, or null for any mismatch (same timing either way). */
export async function authenticate(emailAddress: string, password: string): Promise<string | null> {
  const user = await asService((sql) =>
    one<{ id: string; password_hash: string; status: string }>(
      sql,
      "select id, password_hash, status from users where email = $1",
      [emailAddress.trim().toLowerCase()],
    ),
  );
  if (!user) {
    await burnPasswordCheck(password);
    return null;
  }
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) return null;
  if (user.status !== "active") throw new UserError("This account is not active. Contact support for help.");
  return user.id;
}

export async function changePassword(userId: string, current: string, next: string): Promise<void> {
  if (next.length < PASSWORD_MIN) throw new UserError(`Use at least ${PASSWORD_MIN} characters.`, { next: "Too short." });
  const hash = await asService((sql) => one<{ password_hash: string }>(sql, "select password_hash from users where id = $1", [userId]));
  if (!hash || !(await verifyPassword(current, hash.password_hash))) {
    throw new UserError("Your current password is incorrect.", { current: "Incorrect password." });
  }
  const newHash = await hashPassword(next);
  await asService(async (sql) => {
    await sql.query("update users set password_hash = $2 where id = $1", [userId, newHash]);
    await sql.query("delete from sessions where user_id = $1", [userId]);
  });
}
