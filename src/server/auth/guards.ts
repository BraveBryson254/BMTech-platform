import "server-only";
import { redirect } from "next/navigation";
import { AccessDenied } from "@/server/errors";
import { getViewer, type Viewer } from "./session";

export type Permission =
  | "admins.manage" | "audit.view" | "catalogue.manage" | "content.manage" | "products.moderate"
  | "vendors.review" | "providers.verify" | "services.moderate" | "customers.manage" | "orders.manage"
  | "support.manage" | "finance.view" | "finance.manage" | "settings.manage" | "reviews.moderate";

/** Pages: send signed-out visitors to sign in and come back. */
export async function requireViewer(next?: string): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return viewer;
}

/** Actions: refuse rather than redirect. */
export async function viewerOrThrow(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) throw new AccessDenied("Please sign in first.");
  return viewer;
}

export const isAdmin = (v: Viewer | null) => !!v && v.permissions.size > 0;
export const can = (v: Viewer | null, perm: Permission) => !!v && v.permissions.has(perm);

export async function requirePermission(perm: Permission): Promise<Viewer> {
  const viewer = await viewerOrThrow();
  if (!viewer.permissions.has(perm)) throw new AccessDenied();
  return viewer;
}

export function assertVendorMember(viewer: Viewer, vendorId: string): void {
  if (!viewer.vendorIds.includes(vendorId)) throw new AccessDenied();
}

export function assertProviderMember(viewer: Viewer, providerId: string): void {
  if (!viewer.providerIds.includes(providerId)) throw new AccessDenied();
}
