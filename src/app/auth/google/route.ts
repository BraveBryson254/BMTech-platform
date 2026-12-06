import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { GOOGLE_COOKIE, googleConfigured, startGoogle } from "@/server/auth/google";
import { safeNext } from "@/server/auth/next";

export async function GET(request: Request) {
  if (!googleConfigured()) return NextResponse.redirect(new URL("/login", request.url));
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  const { url, cookie } = startGoogle(next);
  (await cookies()).set(GOOGLE_COOKIE, cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/auth/google",
    maxAge: 10 * 60,
  });
  return NextResponse.redirect(url);
}
