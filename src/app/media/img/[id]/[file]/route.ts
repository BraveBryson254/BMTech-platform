import { NextResponse } from "next/server";
import { IMAGE_WIDTHS, readPublicImage } from "@/server/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Public, re-encoded catalogue images only. Private documents never go through this route. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await params;
  const width = Number(file.replace(/\.webp$/, ""));
  if (!UUID.test(id) || !(IMAGE_WIDTHS as readonly number[]).includes(width)) return new NextResponse("Not found", { status: 404 });
  const bytes = await readPublicImage(id, width as (typeof IMAGE_WIDTHS)[number]);
  if (!bytes) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "content-type": "image/webp", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
