"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { viewerOrThrow } from "@/server/auth/guards";
import { changePassword } from "@/server/auth/accounts";
import { startSession } from "@/server/auth/session";
import { asService, asUser } from "@/server/db";
import { toActionError, type ActionResult } from "@/server/errors";
import { parseForm, phone, text } from "@/server/validation";
import { sendVerificationEmail } from "@/server/auth/tokens";
import { savePreferences, setChannelConsent } from "@/server/notifications/preferences";
import { rateLimit } from "@/server/rate-limit";

const profileSchema = z.object({ fullName: text(2, 120, "Your name"), phone: phone.optional().or(z.literal("").transform(() => undefined)) });

export async function updateProfileAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const viewer = await viewerOrThrow();
    const input = parseForm(profileSchema, data);
    await asService(async (sql) => {
      // A new number hasn't agreed to SMS/WhatsApp: consent for the old one is withdrawn.
      await sql.query(
        "update channel_consents set withdrawn_at = now() where user_id = $1 and withdrawn_at is null and phone is distinct from $2",
        [viewer.id, input.phone ?? null]);
      await sql.query("update users set full_name = $2, phone = $3 where id = $1", [viewer.id, input.fullName, input.phone ?? null]);
    });
    revalidatePath("/account");
    return { ok: true, message: "Profile saved." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function changePasswordAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const viewer = await viewerOrThrow();
    await changePassword(viewer.id, String(data.get("current") ?? ""), String(data.get("next") ?? ""));
    await startSession(viewer.id); // other sessions were signed out; keep this one
    return { ok: true, message: "Password changed. Other devices have been signed out." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function markNotificationsReadAction(): Promise<void> {
  const viewer = await viewerOrThrow();
  await asUser(viewer.id, (sql) => sql.query("update notifications set read_at = now() where user_id = app.uid() and read_at is null"));
  revalidatePath("/account/notifications");
}

export async function notificationPrefsAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const viewer = await viewerOrThrow();
    for (const ch of ["sms", "whatsapp"] as const) {
      await setChannelConsent(viewer.id, ch, data.get(`consent:${ch}`) === "on", "account_settings");
    }
    await savePreferences(viewer.id, data);
    revalidatePath("/account/settings");
    return { ok: true, message: "Notification choices saved." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function resendVerificationAction(): Promise<ActionResult> {
  try {
    const viewer = await viewerOrThrow();
    await rateLimit(`verify:${viewer.id}`, 3, 60 * 60);
    await asService((sql) => sendVerificationEmail(sql, viewer.id));
    return { ok: true, message: `We've sent a new link to ${viewer.email}.` };
  } catch (err) {
    return toActionError(err);
  }
}
