"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { authenticate, createAccount, registerSchema } from "@/server/auth/accounts";
import { requestPasswordReset, resetPassword, resetSchema, verifyEmail } from "@/server/auth/tokens";
import { endSession, requestMeta, startSession } from "@/server/auth/session";
import { toActionError, UserError, type ActionResult } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { email, parseForm } from "@/server/validation";

/** Only same-site relative paths, so `next` can't bounce people to another site. */
function safeNext(value: FormDataEntryValue | null): string {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/account";
}

const loginSchema = z.object({ email, password: z.string().min(1, "Enter your password.").max(200) });

export async function loginAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const next = safeNext(data.get("next"));
  try {
    const input = parseForm(loginSchema, data);
    const { ip } = await requestMeta();
    await rateLimit(`login:ip:${ip ?? "unknown"}`, 20, 15 * 60);
    await rateLimit(`login:email:${input.email}`, 8, 15 * 60);
    const userId = await authenticate(input.email, input.password);
    if (!userId) throw new UserError("That email and password don't match an account.");
    await startSession(userId);
  } catch (err) {
    return toActionError(err);
  }
  redirect(next);
}

export async function registerAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const next = safeNext(data.get("next"));
  try {
    const input = parseForm(registerSchema, data);
    if (data.get("terms") !== "on") throw new UserError("Please accept the terms to continue.", { terms: "Required." });
    const { ip } = await requestMeta();
    await rateLimit(`register:ip:${ip ?? "unknown"}`, 5, 60 * 60);
    const userId = await createAccount(input);
    await startSession(userId);
  } catch (err) {
    return toActionError(err);
  }
  redirect(next);
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/");
}

const forgotSchema = z.object({ email });

export async function forgotPasswordAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const input = parseForm(forgotSchema, data);
    const { ip } = await requestMeta();
    await rateLimit(`reset:ip:${ip ?? "unknown"}`, 10, 60 * 60);
    await rateLimit(`reset:email:${input.email}`, 3, 60 * 60);
    await requestPasswordReset(input.email);
    return { ok: true, message: "If that email has a BMTech account, a reset link is on its way. It works for 30 minutes." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function resetPasswordAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const input = parseForm(resetSchema, data);
    const { ip } = await requestMeta();
    await rateLimit(`reset-submit:ip:${ip ?? "unknown"}`, 20, 60 * 60);
    const userId = await resetPassword(input);
    await startSession(userId);
  } catch (err) {
    return toActionError(err);
  }
  redirect("/account?reset=1");
}

export async function verifyEmailAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const token = String(data.get("token") ?? "");
  if (!(await verifyEmail(token))) return { ok: false, error: "This link has expired or was already used. Send a new one from your account settings." };
  return { ok: true, message: "Thanks — your email is confirmed." };
}
