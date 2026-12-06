import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { finishGoogle, GOOGLE_COOKIE, googleConfigured, resolveGoogleUser } from "@/server/auth/google";
import { requestMeta, startSession } from "@/server/auth/session";
import { UserError } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";

const back = (request: Request, message: string) => {
  const url = new URL("/login", request.url);
  url.searchParams.set("error", message);
  return NextResponse.redirect(url);
};

export async function GET(request: Request) {
  if (!googleConfigured()) return NextResponse.redirect(new URL("/login", request.url));
  const jar = await cookies();
  const saved = jar.get(GOOGLE_COOKIE)?.value;
  jar.delete({ name: GOOGLE_COOKIE, path: "/auth/google" });
  const params = new URL(request.url).searchParams;
  try {
    const { ip } = await requestMeta();
    await rateLimit(`google:ip:${ip ?? "unknown"}`, 30, 15 * 60);
    const { claims, next } = await finishGoogle(
      { code: params.get("code"), state: params.get("state"), error: params.get("error") },
      saved,
    );
    const userId = await resolveGoogleUser(claims);
    await startSession(userId);
    return NextResponse.redirect(new URL(next, request.url));
  } catch (err) {
    if (err instanceof UserError) return back(request, err.message);
    console.error(err);
    return back(request, "Google sign-in didn't work this time. Please try again, or use your email and password.");
  }
}
