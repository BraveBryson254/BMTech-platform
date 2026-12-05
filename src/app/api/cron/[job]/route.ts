import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { JOBS } from "@/server/jobs";

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || secret.length < 24) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request, { params }: { params: Promise<{ job: string }> }) {
  if (!authorised(request)) return new NextResponse("Unauthorized", { status: 401 });
  const job = JOBS[(await params).job];
  if (!job) return new NextResponse("Not found", { status: 404 });
  const started = Date.now();
  const result = await job();
  return NextResponse.json({ ok: true, ms: Date.now() - started, result });
}
