import "server-only";
import { redirect } from "next/navigation";
import { requireViewer } from "@/server/auth/guards";
import { myVendor } from "./queries";

/** Vendor pages: signed in and a member of a vendor; otherwise send them to apply. */
export async function requireVendorPage(path: string, opts: { approved?: boolean } = {}) {
  const viewer = await requireViewer(path);
  const vendor = await myVendor(viewer);
  if (!vendor) redirect("/sell");
  if (opts.approved && vendor.status !== "approved" && vendor.status !== "suspended") redirect("/vendor");
  return { viewer, vendor };
}
