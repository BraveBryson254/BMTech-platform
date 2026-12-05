import { NextResponse } from "next/server";
import { getViewer } from "@/server/auth/session";
import { openPrivateFile } from "@/server/files";

/** Private documents: never cached, never public, decrypted per request after an access check. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return new NextResponse("Not found", { status: 404 });
  const file = await openPrivateFile(viewer, (await params).id);
  if (!file) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      "content-type": file.mime,
      "content-disposition": `attachment; filename="${file.name}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
