"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { viewerOrThrow } from "@/server/auth/guards";
import { getViewer } from "@/server/auth/session";
import { toActionError, type ActionResult } from "@/server/errors";
import { addToCart, updateCartItem } from "@/server/orders/cart";

export async function addToCartAction(_: ActionResult, data: FormData): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/login?next=${encodeURIComponent(String(data.get("back") ?? "/cart"))}`);
  try {
    await addToCart(viewer.id, String(data.get("variantId") ?? ""), Number(data.get("quantity") ?? 1));
    revalidatePath("/cart");
    return { ok: true, message: "Added to your cart." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function cartLineAction(data: FormData): Promise<void> {
  const viewer = await viewerOrThrow();
  const itemId = String(data.get("itemId") ?? "");
  const op = String(data.get("op") ?? "");
  await updateCartItem(viewer.id, itemId, {
    quantity: op === "qty" ? Number(data.get("quantity")) : undefined,
    savedForLater: op === "save" ? true : op === "unsave" ? false : undefined,
    remove: op === "remove",
  }).catch((err) => {
    // Quantity errors are shown on the cart page through the line's availability state.
    if (!(err instanceof Error && err.name === "UserError")) throw err;
  });
  revalidatePath("/cart");
}
