"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission, viewerOrThrow } from "@/server/auth/guards";
import { toActionError, UserError, type ActionResult } from "@/server/errors";
import { cancelUnpaidOrder, placeOrder, retryPayment } from "@/server/orders/checkout";
import { acceptItem, advanceVendorOrder, confirmDelivery, type Fulfilment } from "@/server/orders/fulfilment";
import { approvePayout, buildPayoutsNow, cancelPayout, recordManualPayout, savePayoutAccount } from "@/server/orders/payouts";
import { issueRefund, requestRefund, reviewRefund, sendRefund } from "@/server/orders/refunds";
import { amountFrom, resolveReference } from "@/server/admin/money-ops";
import { openDispute, resolveDispute } from "@/server/payments/disputes";

const str = (d: FormData, k: string) => String(d.get(k) ?? "");

async function attempt(fn: () => Promise<unknown>, paths: string[], message: string): Promise<ActionResult> {
  try {
    await fn();
  } catch (err) {
    return toActionError(err);
  }
  paths.forEach((p) => revalidatePath(p));
  return { ok: true, message };
}

export async function placeOrderAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let url: string;
  try {
    url = (await placeOrder(await viewerOrThrow(), data)).checkoutUrl;
  } catch (err) {
    return toActionError(err);
  }
  redirect(url);
}

export async function retryPaymentAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let url: string;
  try {
    url = await retryPayment(await viewerOrThrow(), str(data, "orderId"));
  } catch (err) {
    return toActionError(err);
  }
  redirect(url);
}

export async function cancelOrderAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => cancelUnpaidOrder(await viewerOrThrow(), str(data, "orderId")), ["/account/orders"], "Order cancelled.");
}

export async function confirmDeliveryAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => confirmDelivery(await viewerOrThrow(), str(data, "vendorOrderId")), ["/account/orders", "/admin/orders"], "Thanks — marked as delivered.");
}

export async function requestRefundAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => requestRefund(await viewerOrThrow(), str(data, "vendorOrderId"), str(data, "reason")), ["/account/orders"], "Refund requested. BMTech will review it and let you know.");
}

const MOVES = new Set<Fulfilment>(["processing", "ready_for_dispatch", "shipped", "cancelled"]);
export async function vendorOrderAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const to = str(data, "to") as Fulfilment;
    if (!MOVES.has(to)) throw new UserError("Unknown action.");
    await advanceVendorOrder(await viewerOrThrow(), str(data, "vendorOrderId"), to, data);
  }, ["/vendor/orders"], "Order updated.");
}

export async function payoutAccountAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const viewer = await viewerOrThrow();
    if (!viewer.vendorIds[0]) throw new UserError("You don't have a vendor account.");
    await savePayoutAccount(viewer, viewer.vendorIds[0], data);
  }, ["/vendor/payouts"], "Payout details saved.");
}

export async function refundDecisionAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const op = str(data, "decision");
    if (op === "send") return sendRefund(str(data, "refundId"));
    if (op !== "approve" && op !== "reject") throw new UserError("Unknown decision.");
    await reviewRefund(str(data, "refundId"), op, str(data, "note") || null);
  }, ["/admin/finance"], "Refund updated.");
}

export async function payoutDecisionAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => {
    await requirePermission("finance.manage");
    const op = str(data, "decision");
    if (op === "approve") return approvePayout(str(data, "payoutId"));
    if (op === "cancel") return cancelPayout(str(data, "payoutId"), str(data, "reason"));
    if (op === "record") return recordManualPayout(str(data, "payoutId"), str(data, "reference"));
    throw new UserError("Unknown decision.");
  }, ["/admin/finance"], "Payout updated.");
}

export async function fxClearAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const { clearManualRate } = await import("@/server/fx");
  return attempt(() => clearManualRate(String(data.get("base")), String(data.get("quote"))), ["/admin/finance"], "Override switched off.");
}

export async function fxRateAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const { setManualRate } = await import("@/server/fx");
  return attempt(() => setManualRate(data), ["/admin/finance", "/vendor/subscription", "/provider/subscription", "/sell"], "Exchange rate saved.");
}

export async function acceptItemAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => acceptItem(await viewerOrThrow(), str(data, "vendorOrderId"), str(data, "note") || undefined), ["/account/orders", "/admin/orders"], "Accepted. Thank you.");
}

export async function buildPayoutsAction(): Promise<ActionResult> {
  let made = 0;
  const r = await attempt(async () => { made = await buildPayoutsNow(); }, ["/admin/finance"], "");
  return r.ok ? { ok: true, message: made ? `${made} payout${made > 1 ? "s" : ""} built.` : "Nothing is ready to pay yet." } : r;
}

export async function issueRefundAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => issueRefund(await resolveReference(str(data, "reference")), amountFrom(data), str(data, "reason")), ["/admin/finance"], "Refund sent to the payment provider.");
}

export async function disputeAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return attempt(async () => {
    if (str(data, "op") === "open") return void (await openDispute({ ...(await resolveReference(str(data, "reference"))), reason: str(data, "reason") }));
    const outcome = str(data, "outcome");
    if (outcome !== "won" && outcome !== "lost" && outcome !== "closed") throw new UserError("Choose an outcome.", { outcome: "Required." });
    await resolveDispute(str(data, "disputeId"), outcome, str(data, "note"));
  }, ["/admin/finance"], "Dispute updated.");
}
