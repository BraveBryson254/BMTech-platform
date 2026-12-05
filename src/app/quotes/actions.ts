"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { viewerOrThrow } from "@/server/auth/guards";
import { getViewer } from "@/server/auth/session";
import { toActionError, UserError, type ActionResult } from "@/server/errors";
import { acceptQuote, cancelQuoteGroup, createQuoteRequest, declineRequest, postMessage, sendQuote } from "@/server/quotes/quotes";

const str = (d: FormData, k: string) => String(d.get(k) ?? "");

async function vendorViewer() {
  const viewer = await viewerOrThrow();
  if (!viewer.vendorIds.length) throw new UserError("You don't have a vendor account.");
  return viewer;
}

export async function requestQuoteAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login?next=/quotes/new");
  let id: string;
  try {
    id = await createQuoteRequest(viewer, data);
  } catch (err) {
    return toActionError(err);
  }
  redirect(`/account/quotes/${id}?sent=1`);
}

export async function acceptQuoteAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let url: string;
  try {
    url = await acceptQuote(await viewerOrThrow(), str(data, "quoteId"), data);
  } catch (err) {
    return toActionError(err);
  }
  redirect(url);
}

export async function cancelQuoteGroupAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    await cancelQuoteGroup(await viewerOrThrow(), str(data, "groupId"));
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/account/quotes");
  return { ok: true, message: "Request cancelled." };
}

export async function quoteMessageAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    await postMessage(await viewerOrThrow(), str(data, "requestId"), str(data, "body"), data.get("clarify") === "on");
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/account/quotes");
  revalidatePath("/vendor/quotes");
  return { ok: true, message: "Message sent." };
}

export async function sendQuoteAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    await sendQuote(await vendorViewer(), str(data, "requestId"), data);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/vendor/quotes");
  return { ok: true, message: "Quote sent to the customer." };
}

export async function declineQuoteAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    await declineRequest(await vendorViewer(), str(data, "requestId"), str(data, "reason"));
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/vendor/quotes");
  return { ok: true, message: "Request declined." };
}
