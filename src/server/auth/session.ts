import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { asService, one } from "@/server/db";

export const SESSION_COOKIE = "bm_session";
const SESSION_DAYS = 30;

export interface Viewer {
  id: string;
  email: string;
  fullName: string;
  permissions: ReadonlySet<string>;
  vendorIds: readonly string[];
  providerIds: readonly string[];
}

const digest = (token: string) => createHash("sha256").update(token).digest();

export async function requestMeta(): Promise<{ ip: string | null; userAgent: string | null }> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  return { ip: ip && /^[0-9a-f.:]+$/i.test(ip) ? ip : null, userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
}

/** Start a session for a user, replacing any session this browser already had. */
export async function startSession(userId: string): Promise<void> {
  const jar = await cookies();
  const previous = jar.get(SESSION_COOKIE)?.value;
  const token = randomBytes(32).toString("base64url");
  const { ip, userAgent } = await requestMeta();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await asService(async (sql) => {
    if (previous) await sql.query("delete from sessions where token_hash = $1", [digest(previous)]);
    await sql.query(
      "insert into sessions (user_id, token_hash, expires_at, ip, user_agent) values ($1, $2, $3, $4, $5)",
      [userId, digest(token), expires, ip, userAgent],
    );
  });
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await asService((sql) => sql.query("delete from sessions where token_hash = $1", [digest(token)]));
  jar.delete(SESSION_COOKIE);
}

const VIEWER_SQL = `select u.id, u.email, u.full_name,
        coalesce((select array_agg(distinct rp.permission_code) from admin_roles ar
                  join role_permissions rp on rp.role_code = ar.role_code where ar.user_id = u.id), '{}') perms,
        coalesce((select array_agg(vendor_id) from vendor_members where user_id = u.id), '{}') vendors,
        coalesce((select array_agg(provider_id) from provider_members where user_id = u.id), '{}') providers
   from users u`;

type ViewerRow = { id: string; email: string; full_name: string; perms: string[]; vendors: string[]; providers: string[] };
const toViewer = (row: ViewerRow): Viewer => ({
  id: row.id,
  email: row.email,
  fullName: row.full_name,
  permissions: new Set(row.perms),
  vendorIds: row.vendors,
  providerIds: row.providers,
});

/** Build a viewer for a known active user id (sessions, jobs and tests). */
export async function viewerById(userId: string): Promise<Viewer | null> {
  const row = await asService((sql) => one<ViewerRow>(sql, `${VIEWER_SQL} where u.id = $1 and u.status = 'active'`, [userId]));
  return row && toViewer(row);
}

/** The signed-in person for this request, or null. Cached per request. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = await asService((sql) =>
    one<ViewerRow>(
      sql,
      `${VIEWER_SQL} join sessions s on s.user_id = u.id where s.token_hash = $1 and s.expires_at > now() and u.status = 'active'`,
      [digest(token)],
    ),
  );
  return row && toViewer(row);
});
