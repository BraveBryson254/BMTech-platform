import { viewerById, type Viewer } from "@/server/auth/session";

const g = globalThis as unknown as { __viewerId?: string | null };

/** Act as this user for code that calls getViewer(); returns the viewer object for direct calls. */
export async function actAs(userId: string | null): Promise<Viewer> {
  g.__viewerId = userId;
  return userId ? ((await viewerById(userId)) as Viewer) : (null as unknown as Viewer);
}
