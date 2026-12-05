import "server-only";
import { notFound } from "next/navigation";
import { requireViewer, type Permission } from "@/server/auth/guards";

/** Admin pages: sign-in first, then a 404 (not a hint) for people without the permission. */
export async function requireAdminPage(path: string, perm?: Permission) {
  const viewer = await requireViewer(path);
  if (viewer.permissions.size === 0 || (perm && !viewer.permissions.has(perm))) notFound();
  return viewer;
}
