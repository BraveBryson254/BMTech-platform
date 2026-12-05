"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission, viewerOrThrow } from "@/server/auth/guards";
import { getViewer } from "@/server/auth/session";
import { toActionError, UserError, type ActionResult } from "@/server/errors";
import { savePayoutAccount } from "@/server/orders/payouts";
import { cancelBooking, holdBooking, providerBookingAction, retryBookingPayment } from "@/server/providers/bookings";
import { confirmLicenceRule, decideLicence, decideProvider, submitProviderApplication, submitRenewal, type ProviderDecision } from "@/server/providers/onboarding";
import { moderateService, saveAvailability, saveService, setServiceActive } from "@/server/providers/services";

const str = (d: FormData, k: string) => String(d.get(k) ?? "");

async function run(fn: () => Promise<unknown>, paths: string[], message: string): Promise<ActionResult> {
  try {
    await fn();
  } catch (err) {
    return toActionError(err);
  }
  paths.forEach((p) => revalidatePath(p));
  return { ok: true, message };
}

async function providerViewer() {
  const viewer = await viewerOrThrow();
  if (!viewer.providerIds[0]) throw new UserError("You don't have a provider profile.");
  return { viewer, providerId: viewer.providerIds[0] };
}

export async function applyProviderAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login?next=/join/provider");
  try {
    await submitProviderApplication(viewer, data);
  } catch (err) {
    return toActionError(err);
  }
  redirect("/provider?applied=1");
}

export async function renewalAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return run(async () => { const { viewer, providerId } = await providerViewer(); await submitRenewal(viewer, providerId, data); }, ["/provider"], "Licence uploaded. BMTech will verify it with the regulator.");
}

export async function serviceAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let id: string;
  try {
    const { viewer, providerId } = await providerViewer();
    id = await saveService(viewer, providerId, str(data, "serviceId") || null, data);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/provider/services");
  redirect(`/provider/services/${id}?saved=1`);
}

export async function serviceActiveAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return run(async () => setServiceActive((await providerViewer()).viewer, str(data, "serviceId"), data.get("active") === "1"), ["/provider/services"], "Updated.");
}

export async function availabilityAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return run(async () => { const { viewer, providerId } = await providerViewer(); await saveAvailability(viewer, providerId, data); }, ["/provider/availability"], "Opening hours saved.");
}

export async function providerBookingMoveAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return run(async () => {
    const move = str(data, "move");
    if (!["confirm", "decline", "complete", "no_show"].includes(move)) throw new UserError("Unknown action.");
    await providerBookingAction((await providerViewer()).viewer, str(data, "bookingId"), move as "confirm", str(data, "note") || null);
  }, ["/provider/bookings"], "Booking updated.");
}

export async function providerPayoutAccountAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return run(async () => { const { viewer, providerId } = await providerViewer(); await savePayoutAccount(viewer, providerId, data, "provider"); }, ["/provider/payouts"], "Payout details saved.");
}

export async function bookAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/login?next=${encodeURIComponent(str(data, "back") || "/services")}`);
  let url: string;
  try {
    url = (await holdBooking(viewer, str(data, "serviceId"), str(data, "startsAt"), str(data, "deliveryMode"), str(data, "notes").slice(0, 1000) || null)).checkoutUrl;
  } catch (err) {
    return toActionError(err);
  }
  redirect(url);
}

export async function retryBookingAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let url: string;
  try {
    url = await retryBookingPayment(await viewerOrThrow(), str(data, "bookingId"));
  } catch (err) {
    return toActionError(err);
  }
  redirect(url);
}

export async function cancelBookingAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let outcome = "";
  const r = await run(async () => { outcome = await cancelBooking(await viewerOrThrow(), str(data, "bookingId"), str(data, "reason")); }, ["/account/bookings"], "");
  if (!r.ok) return r;
  return { ok: true, message: { released: "Booking cancelled.", refund_started: "Booking cancelled. A full refund has been started.", refund_requested: "Booking cancelled. Because it was within 24 hours, BMTech will review the refund." }[outcome] };
}

// Admin
export async function licenceDecisionAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const d = str(data, "decision");
  if (d === "revoke") {
    const { revokeLicence } = await import("@/server/providers/onboarding");
    return run(() => revokeLicence(str(data, "licenceId"), str(data, "reason")), ["/admin/providers"], "Licence revoked and the provider suspended.");
  }
  if (d !== "verify" && d !== "reject") return { ok: false, error: "Unknown decision." };
  return run(() => decideLicence(str(data, "licenceId"), d, data), ["/admin/providers"], d === "verify" ? "Licence verified." : "Licence rejected.");
}

export async function providerDecisionAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const d = str(data, "decision") as ProviderDecision;
  if (!["verify", "reject", "suspend", "reinstate"].includes(d)) return { ok: false, error: "Unknown decision." };
  return run(() => decideProvider(str(data, "providerId"), d, str(data, "reason") || null), ["/admin/providers"], "Decision saved.");
}

export async function licenceRuleAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return run(() => confirmLicenceRule(str(data, "professionId"), str(data, "country") || "KE", data), ["/admin/providers"], "Licence rule confirmed.");
}

export async function serviceModerationAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  return run(async () => {
    await requirePermission("services.moderate");
    const d = str(data, "decision");
    if (d !== "approve" && d !== "reject") throw new UserError("Unknown decision.");
    await moderateService(str(data, "serviceId"), d, str(data, "note") || null);
  }, ["/admin/services"], "Saved.");
}

export async function rescheduleRequestAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const { requestReschedule } = await import("@/server/providers/reschedule");
  return run(async () => requestReschedule(await viewerOrThrow(), str(data, "bookingId"), str(data, "startsAt"), str(data, "reason")),
    ["/account/bookings", "/provider/bookings"], "Request sent. You'll be notified when they answer.");
}

export async function rescheduleAnswerAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const { answerReschedule } = await import("@/server/providers/reschedule");
  const answer = str(data, "answer");
  if (answer !== "accept" && answer !== "decline" && answer !== "withdraw") return { ok: false, error: "Unknown answer." };
  return run(async () => answerReschedule(await viewerOrThrow(), str(data, "requestId"), answer, str(data, "note") || null),
    ["/account/bookings", "/provider/bookings"], answer === "accept" ? "Booking moved." : answer === "decline" ? "Request declined." : "Request withdrawn.");
}

export async function reviewBookingAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const { reviewBooking } = await import("@/server/reviews");
  return run(async () => reviewBooking(await viewerOrThrow(), str(data, "bookingId"), data), ["/account/bookings"], "Thank you for your review.");
}

export async function reportReviewAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const { reportReview } = await import("@/server/reviews");
  return run(async () => reportReview(await viewerOrThrow(), str(data, "reviewId"), str(data, "reason"), str(data, "detail") || null), [], "Thanks. A moderator will look at it.");
}
