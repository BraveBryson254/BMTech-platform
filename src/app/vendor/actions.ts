"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { viewerOrThrow } from "@/server/auth/guards";
import { getViewer } from "@/server/auth/session";
import { toActionError, UserError, type ActionResult } from "@/server/errors";
import { submitVendorApplication, updateStore } from "@/server/vendors/onboarding";
import {
  addProductImage, archiveProduct, bulkMessage, bulkVendorProducts, saveProduct, saveVariant, setPublished, setStock, submitForApproval, updateProductImage,
} from "@/server/vendors/products";
import { importProducts } from "@/server/vendors/import";

async function vendorId() {
  const viewer = await viewerOrThrow();
  if (!viewer.vendorIds[0]) throw new UserError("You don't have a vendor account.");
  return { viewer, vendorId: viewer.vendorIds[0] };
}

export async function applyAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login?next=/sell");
  try {
    await submitVendorApplication(viewer, data);
  } catch (err) {
    return toActionError(err);
  }
  redirect("/vendor?applied=1");
}

export async function storeAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { viewer, vendorId: id } = await vendorId();
    const file = (k: string) => (data.get(k) instanceof File ? (data.get(k) as File) : undefined);
    await updateStore(viewer, id, data, { logo: file("logo"), cover: file("cover") });
    revalidatePath("/vendor/store");
    return { ok: true, message: "Store saved." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function productAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let id: string;
  try {
    const { viewer, vendorId: vid } = await vendorId();
    const existing = String(data.get("productId") ?? "") || null;
    id = await saveProduct(viewer, vid, existing, data);
    if (existing) {
      revalidatePath(`/vendor/products/${id}`);
      return { ok: true, message: "Saved." };
    }
  } catch (err) {
    return toActionError(err);
  }
  redirect(`/vendor/products/${id}?created=1`);
}

export async function variantAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { viewer } = await vendorId();
    const productId = String(data.get("productId"));
    await saveVariant(viewer, productId, String(data.get("variantId") ?? "") || null, data);
    revalidatePath(`/vendor/products/${productId}`);
    return { ok: true, message: "Option saved." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function stockAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { viewer } = await vendorId();
    await setStock(viewer, String(data.get("variantId")), Number(data.get("stock")));
    revalidatePath(`/vendor/products/${data.get("productId")}`);
    return { ok: true, message: "Stock updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function imageAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { viewer } = await vendorId();
    const productId = String(data.get("productId"));
    const file = data.get("image");
    if (!(file instanceof File) || !file.size) throw new UserError("Choose a photo.", { image: "Required." });
    await addProductImage(viewer, productId, file, String(data.get("alt") ?? ""));
    revalidatePath(`/vendor/products/${productId}`);
    return { ok: true, message: "Photo added." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function imageOpAction(data: FormData): Promise<void> {
  const { viewer } = await vendorId();
  await updateProductImage(viewer, String(data.get("imageId")), data.get("op") === "primary" ? "primary" : "remove");
  revalidatePath(`/vendor/products/${data.get("productId")}`);
}

export async function productStateAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { viewer } = await vendorId();
    const productId = String(data.get("productId"));
    const op = String(data.get("op"));
    if (op === "submit") await submitForApproval(viewer, productId);
    else if (op === "publish" || op === "unpublish") await setPublished(viewer, productId, op === "publish");
    else if (op === "archive") await archiveProduct(viewer, productId);
    else throw new UserError("Unknown action.");
    revalidatePath(`/vendor/products/${productId}`);
    revalidatePath("/vendor/products");
    return { ok: true, message: { submit: "Submitted for approval.", publish: "Published.", unpublish: "Unpublished.", archive: "Archived." }[op] };
  } catch (err) {
    return toActionError(err);
  }
}



export async function importAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { viewer, vendorId: vid } = await vendorId();
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) throw new UserError("Choose a CSV file.");
    if (file.size > 2 * 1024 * 1024) throw new UserError("That file is over 2 MB. Split it into smaller files.");
    const { created, failed } = await importProducts(viewer, vid, await file.text());
    revalidatePath("/vendor/products");
    const head = `${created.length} draft${created.length === 1 ? "" : "s"} created.`;
    if (!failed.length) return { ok: true, message: `${head} Open each one under Products to add photos and submit it.` };
    const rows = failed.slice(0, 20).map((f) => `Row ${f.row} (${f.name}): ${f.error}`).join(" | ");
    return { ok: false, error: `${head} ${failed.length} row${failed.length === 1 ? "" : "s"} need fixing: ${rows}${failed.length > 20 ? " | …" : ""}` };
  } catch (err) {
    return toActionError(err);
  }
}

export async function bulkProductsAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    const { viewer } = await vendorId();
    const op = String(data.get("op") ?? "submit");
    if (op !== "submit" && op !== "publish" && op !== "unpublish") throw new UserError("Unknown action.");
    const result = await bulkVendorProducts(viewer, data.getAll("ids").map(String), op);
    revalidatePath("/vendor/products");
    return bulkMessage(result, { submit: "submitted for approval", publish: "published", unpublish: "unpublished" }[op]);
  } catch (err) {
    return toActionError(err);
  }
}
