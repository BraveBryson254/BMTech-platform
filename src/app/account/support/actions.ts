"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addCustomerNote, setCustomerStatus } from "@/server/admin/customers";
import { viewerOrThrow } from "@/server/auth/guards";
import { toActionError, type ActionResult } from "@/server/errors";
import { customerReply, ESCALATE_TO, escalateTicket, openTicket, staffReply, updateTicket } from "@/server/support";

const str = (d: FormData, k: string) => String(d.get(k) ?? "");

async function run(fn: () => Promise<unknown>, paths: string[], message: string): Promise<ActionResult> {
  try {
    await fn();
    paths.forEach((p) => revalidatePath(p));
    return { ok: true, message };
  } catch (err) {
    return toActionError(err);
  }
}

// Customer
export async function openTicketAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let id: string;
  try {
    id = await openTicket(await viewerOrThrow(), data);
  } catch (err) {
    return toActionError(err);
  }
  redirect(`/account/support/${id}`);
}

export async function customerReplyAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const id = str(data, "ticketId");
  return run(async () => customerReply(await viewerOrThrow(), id, str(data, "body")), [`/account/support/${id}`], "Sent.");
}

// Staff (support.manage / customers.manage are checked in the server functions)
export async function staffReplyAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const id = str(data, "ticketId");
  const internal = str(data, "internal") === "on";
  return run(() => staffReply(id, str(data, "body"), internal), [`/admin/support/${id}`, "/admin/support"], internal ? "Note added." : "Reply sent to the customer.");
}

export async function updateTicketAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const id = str(data, "ticketId");
  const input = Object.fromEntries([...data.entries()].filter(([k, v]) => ["status", "priority", "assignee", "resolution"].includes(k) && v !== ""));
  return run(() => updateTicket(id, input), [`/admin/support/${id}`, "/admin/support"], "Ticket updated.");
}

export async function escalateTicketAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const id = str(data, "ticketId");
  return run(() => escalateTicket(id, str(data, "to") as keyof typeof ESCALATE_TO, str(data, "reason")), [`/admin/support/${id}`, "/admin/support"], "Escalated.");
}

export async function customerStatusAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const id = str(data, "userId");
  return run(() => setCustomerStatus(id, data), [`/admin/customers/${id}`, "/admin/customers"], str(data, "action") === "suspend" ? "Account suspended and signed out." : "Account reactivated.");
}

export async function customerNoteAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const id = str(data, "userId");
  return run(() => addCustomerNote(id, str(data, "body")), [`/admin/customers/${id}`], "Note saved.");
}
