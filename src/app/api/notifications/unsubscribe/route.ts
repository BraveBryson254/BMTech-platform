import { unsubscribe } from "@/server/notifications/unsubscribe";

/** One-click unsubscribe (RFC 8058) used by mail apps via the List-Unsubscribe-Post header. */
export async function POST(req: Request): Promise<Response> {
  const token = new URL(req.url).searchParams.get("t") ?? "";
  const r = await unsubscribe(token);
  return new Response(null, { status: r.ok ? 200 : 400 });
}
