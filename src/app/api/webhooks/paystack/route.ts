import { NextResponse } from "next/server";
import { handleWebhook } from "@/server/payments/webhook";

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 1_000_000) return new NextResponse(null, { status: 413 });
  const { status } = await handleWebhook(raw, request.headers);
  return new NextResponse(null, { status });
}
