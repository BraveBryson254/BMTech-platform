import { NextResponse, type NextRequest } from "next/server";
import { endSession } from "@/server/auth/session";
import { sameOrigin } from "@/server/http";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return new NextResponse("Forbidden", { status: 403 });
  await endSession();
  return NextResponse.redirect(new URL("/", request.url), 303);
}
