"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addAttribute, removeAttribute, saveBrand, saveCategory, setBrandActive } from "@/server/admin/catalogue";
import { toActionError, type ActionResult } from "@/server/errors";

export async function saveCategoryAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  let id: string;
  try {
    id = await saveCategory(data);
  } catch (err) {
    return toActionError(err);
  }
  revalidatePath("/admin/catalogue");
  redirect(`/admin/catalogue/${id}?saved=1`);
}

export async function addAttributeAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    await addAttribute(data);
    revalidatePath(`/admin/catalogue/${data.get("categoryId")}`);
    return { ok: true, message: "Attribute added." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function removeAttributeAction(data: FormData): Promise<void> {
  await removeAttribute(String(data.get("id")));
  revalidatePath(`/admin/catalogue/${data.get("categoryId")}`);
}

export async function saveBrandAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  try {
    await saveBrand(data);
    revalidatePath("/admin/brands");
    return { ok: true, message: "Brand added." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function toggleBrandAction(data: FormData): Promise<void> {
  await setBrandActive(String(data.get("id")), data.get("active") === "1");
  revalidatePath("/admin/brands");
}
