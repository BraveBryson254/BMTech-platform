"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { viewerOrThrow } from "@/server/auth/guards";
import { toActionError, UserError, type ActionResult } from "@/server/errors";
import { cancelSubscription, resumeSubscription, startSubscriptionPayment, stopAutoRenew, type Subject } from "@/server/subscriptions";

/** The vendor or provider account of the signed-in person, from the form's `kind`. Membership is checked again server-side. */
async function subject(data: FormData) {
  const viewer = await viewerOrThrow();
  const kind = data.get("kind") === "provider" ? "provider" : "vendor";
  const id = kind === "vendor" ? viewer.vendorIds[0] : viewer.providerIds[0];
  if (!id) throw new UserError(`You don't have a ${kind} account.`);
  return { viewer, s: { kind, id } as Subject, path: `/${kind}/subscription` };
}

export async function paySubscriptionAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let url: string;
  try {
    const { viewer, s } = await subject(data);
    url = await startSubscriptionPayment(viewer, s, data.get("method") === "card_auto" ? "card_auto" : "prompt");
  } catch (err) {
    return toActionError(err);
  }
  redirect(url);
}

export async function subscriptionChangeAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { viewer, s, path } = await subject(data);
    const op = String(data.get("op"));
    if (op === "auto_off") await stopAutoRenew(viewer, s);
    else if (op === "cancel") await cancelSubscription(viewer, s, String(data.get("reason") ?? ""));
    else if (op === "resume") await resumeSubscription(viewer, s);
    else throw new UserError("Unknown action.");
    revalidatePath(path);
    return { ok: true, message: { auto_off: "Automatic renewal is off.", cancel: "Cancellation saved.", resume: "Your subscription will continue." }[op] };
  } catch (err) {
    return toActionError(err);
  }
}
