"use server";

import type { ActionResult } from "@/server/errors";
import { unsubscribe } from "@/server/notifications/unsubscribe";

export async function unsubscribeAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const r = await unsubscribe(String(data.get("t") ?? ""));
  return r.ok ? { ok: true, message: `Done. You won't get ${r.label!.toLowerCase()} emails any more.` } : { ok: false, error: "This link isn't valid." };
}
