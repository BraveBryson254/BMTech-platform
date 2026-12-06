"use server";

import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/server/errors";
import { decideVendor, type VendorDecision } from "@/server/vendors/onboarding";
import { adminUnpublish, bulkApprove, bulkMessage, moderateProduct, type ProductDecision } from "@/server/vendors/products";
import { addFeatured, removeFeatured, saveBanner, setBannerActive, type FeatureKind } from "@/server/admin/content";
import { decideCommission, proposeCommission, savePlan, updateSettings } from "@/server/admin/settings";
import { grantRole, revokeRole } from "@/server/admin/team";
import { deleteVideo, saveVideo, setVideoPublished } from "@/server/media/videos";

export async function vendorDecisionAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const id = String(data.get("vendorId"));
    const decision = String(data.get("decision")) as VendorDecision;
    await decideVendor(id, decision, String(data.get("reason") ?? "").trim() || null);
    revalidatePath(`/admin/vendors/${id}`);
    revalidatePath("/admin/vendors");
    return { ok: true, message: "Decision recorded and the vendor notified." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function productDecisionAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const id = String(data.get("productId"));
    const decision = String(data.get("decision"));
    const note = String(data.get("note") ?? "").trim();
    if (decision === "take_down") await adminUnpublish(id, note);
    else await moderateProduct(id, decision as ProductDecision, note || null);
    revalidatePath(`/admin/products/${id}`);
    revalidatePath("/admin/products");
    return { ok: true, message: "Decision recorded and the vendor notified." };
  } catch (err) {
    return toActionError(err);
  }
}


async function done(fn: () => Promise<unknown>, paths: string[], message: string): Promise<ActionResult> {
  try {
    await fn();
    for (const p of paths) revalidatePath(p);
    return { ok: true, message };
  } catch (err) {
    return toActionError(err);
  }
}
const s = (d: FormData, k: string) => String(d.get(k) ?? "").trim();

export async function settingsAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let n = 0;
  const r = await done(async () => { n = await updateSettings(data); }, ["/admin/settings"], "");
  return r.ok ? { ok: true, message: n ? `Saved ${n} change${n === 1 ? "" : "s"}.` : "Nothing changed." } : r;
}
export const planAction = async (_: ActionResult, data: FormData) => done(() => savePlan(data), ["/admin/settings", "/sell"], "Plan saved. The next renewal uses this price.");
export const proposeCommissionAction = async (_: ActionResult, data: FormData) => done(() => proposeCommission(data), ["/admin/settings"], "Proposed. It applies only after approval.");
export async function commissionDecisionAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const d = s(data, "decision");
  if (d !== "approve" && d !== "deactivate") return { ok: false, error: "Unknown decision." };
  return done(() => decideCommission(s(data, "ruleId"), d), ["/admin/settings"], d === "approve" ? "Approved. New orders use this rule." : "Rule switched off.");
}
export const grantRoleAction = async (_: ActionResult, data: FormData) => done(() => grantRole(s(data, "email"), s(data, "role")), ["/admin/team"], "Role granted.");
export const revokeRoleAction = async (_: ActionResult, data: FormData) => done(() => revokeRole(s(data, "userId"), s(data, "role")), ["/admin/team"], "Role removed.");
export const bannerAction = async (_: ActionResult, data: FormData) => done(() => saveBanner(s(data, "bannerId") || null, data), ["/admin/content", "/"], "Banner saved.");
export const bannerActiveAction = async (_: ActionResult, data: FormData) => done(() => setBannerActive(s(data, "bannerId"), s(data, "active") === "1"), ["/admin/content", "/"], "Saved.");
export const featureAction = async (_: ActionResult, data: FormData) => done(() => addFeatured(s(data, "kind") as FeatureKind, s(data, "ref"), Number(s(data, "sort")) || 0), ["/admin/content", "/"], "Featured.");
export const unfeatureAction = async (_: ActionResult, data: FormData) => done(() => removeFeatured(s(data, "kind") as FeatureKind, s(data, "refId")), ["/admin/content", "/"], "Removed.");

export async function subaccountAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { setSubaccount } = await import("@/server/admin/money-ops");
    const id = String(data.get("vendorId"));
    await setSubaccount(id, String(data.get("code") ?? ""));
    revalidatePath(`/admin/vendors/${id}`);
    return { ok: true, message: "Subaccount saved." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function moderateReviewAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { moderateReview } = await import("@/server/reviews");
    const op = String(data.get("op"));
    if (op !== "publish" && op !== "hide" && op !== "remove") return { ok: false, error: "Unknown action." };
    await moderateReview(String(data.get("reviewId")), op, String(data.get("note") ?? "") || null);
    revalidatePath("/admin/reviews");
    return { ok: true, message: "Review updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function bulkApproveAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const result = await bulkApprove(data.getAll("ids").map(String));
    revalidatePath("/admin/products");
    return bulkMessage(result, "approved");
  } catch (err) {
    return toActionError(err);
  }
}

const VIDEO_PATHS = ["/admin/videos", "/knowledge"];
export const videoAction = async (_: ActionResult, data: FormData) =>
  done(() => saveVideo(s(data, "videoId") || null, data), VIDEO_PATHS, s(data, "videoId") ? "Video saved." : "Video added.");
export const videoPublishAction = async (_: ActionResult, data: FormData) =>
  done(() => setVideoPublished(s(data, "videoId"), s(data, "publish") === "1"), VIDEO_PATHS, s(data, "publish") === "1" ? "Published." : "Hidden from the site.");
export const videoDeleteAction = async (_: ActionResult, data: FormData) =>
  done(() => deleteVideo(s(data, "videoId")), VIDEO_PATHS, "Video removed.");
