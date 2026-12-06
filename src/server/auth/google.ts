import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { audit } from "@/server/audit";
import { asService, one } from "@/server/db";
import { UserError } from "@/server/errors";
import { notify } from "@/server/notifications/notify";

/**
 * "Continue with Google": OpenID Connect authorization-code flow with PKCE.
 * Hidden until GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. The ID token comes straight
 * from Google's token endpoint over TLS, so its claims are checked (issuer, audience, expiry,
 * nonce) rather than its signature, as OpenID Connect allows for that channel.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
export const GOOGLE_COOKIE = "bm_google";
/** Google-only accounts have no usable password until the owner sets one with "Forgot your password?". */
const NO_PASSWORD = "!google";

export function googleConfigured(): boolean {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.NEXT_PUBLIC_SITE_URL);
}

const redirectUri = () => `${process.env.NEXT_PUBLIC_SITE_URL!.replace(/\/$/, "")}/auth/google/callback`;
const b64url = (buf: Buffer) => buf.toString("base64url");

export interface GoogleStart { url: string; cookie: string }

/** The authorization URL plus the cookie value that the callback must echo back. */
export function startGoogle(next: string): GoogleStart {
  const state = b64url(randomBytes(24));
  const nonce = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: `${AUTH_URL}?${params}`, cookie: JSON.stringify({ state, nonce, verifier, next }) };
}

export interface GoogleClaims { sub: string; email: string; email_verified: boolean; name?: string }

type Fetch = typeof fetch;

/** Exchanges the code and returns checked claims. Throws UserError for anything a person can retry. */
export async function finishGoogle(
  query: { code?: string | null; state?: string | null; error?: string | null },
  cookieValue: string | undefined,
  fetcher: Fetch = fetch,
): Promise<{ claims: GoogleClaims; next: string }> {
  if (query.error) throw new UserError("Google sign-in was cancelled.");
  let saved: { state: string; nonce: string; verifier: string; next: string };
  try {
    saved = JSON.parse(cookieValue ?? "");
  } catch {
    throw new UserError("Your Google sign-in expired. Please try again.");
  }
  if (!query.code || !query.state || query.state !== saved.state) throw new UserError("Your Google sign-in expired. Please try again.");

  const res = await fetcher(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: query.code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
      code_verifier: saved.verifier,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const { id_token: idToken } = (await res.json()) as { id_token?: string };
  if (!idToken) throw new Error("Google returned no ID token.");

  const claims = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
  const now = Math.floor(Date.now() / 1000);
  if (!ISSUERS.has(String(claims.iss))) throw new Error("Google ID token has an unexpected issuer.");
  if (claims.aud !== process.env.GOOGLE_CLIENT_ID) throw new Error("Google ID token was issued for another app.");
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new UserError("Your Google sign-in expired. Please try again.");
  if (claims.nonce !== saved.nonce) throw new UserError("Your Google sign-in expired. Please try again.");
  if (typeof claims.sub !== "string" || typeof claims.email !== "string") throw new Error("Google ID token is missing its subject or email.");
  return {
    claims: {
      sub: claims.sub,
      email: claims.email.trim().toLowerCase(),
      email_verified: claims.email_verified === true || claims.email_verified === "true",
      name: typeof claims.name === "string" ? claims.name : undefined,
    },
    next: saved.next,
  };
}

function displayName(claims: GoogleClaims): string {
  const name = (claims.name ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  if (name.length >= 2) return name;
  const local = claims.email.split("@")[0]!.replace(/[._-]+/g, " ").trim();
  return local.length >= 2 ? local.slice(0, 120) : "BMTech customer";
}

/**
 * The BMTech user for a Google account: the linked one; else the account with the same
 * Google-verified email (linked now); else a new customer account. Returns the user id.
 */
export async function resolveGoogleUser(claims: GoogleClaims): Promise<string> {
  if (!claims.email_verified) throw new UserError("Google hasn't verified that email address, so it can't be used to sign in.");
  return asService(async (sql) => {
    const linked = await one<{ user_id: string; status: string }>(
      sql,
      `select i.user_id, u.status from user_identities i join users u on u.id = i.user_id
       where i.provider = 'google' and i.subject = $1`,
      [claims.sub],
    );
    if (linked) {
      if (linked.status !== "active") throw new UserError("This account is not active. Contact support for help.");
      await sql.query("update user_identities set last_used_at = now(), email = $2 where provider = 'google' and subject = $1", [claims.sub, claims.email]);
      return linked.user_id;
    }

    const existing = await one<{ id: string; status: string }>(sql, "select id, status from users where email = $1", [claims.email]);
    if (existing) {
      if (existing.status !== "active") throw new UserError("This account is not active. Contact support for help.");
      await sql.query("insert into user_identities (provider, subject, user_id, email) values ('google', $1, $2, $3)", [claims.sub, existing.id, claims.email]);
      await sql.query("update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1", [existing.id]);
      await audit(sql, { actorId: existing.id, actorKind: "user", action: "auth.google_linked", targetType: "user", targetId: existing.id, before: null, after: { email: claims.email } });
      return existing.id;
    }

    const user = await one<{ id: string }>(
      sql,
      "insert into users (email, full_name, password_hash, email_verified_at) values ($1, $2, $3, now()) returning id",
      [claims.email, displayName(claims), NO_PASSWORD],
    );
    await sql.query("insert into customer_profiles (user_id) values ($1)", [user!.id]);
    await sql.query("insert into user_identities (provider, subject, user_id, email) values ('google', $1, $2, $3)", [claims.sub, user!.id, claims.email]);
    await notify(sql, user!.id, {
      template: "account.welcome",
      title: "Welcome to BMTech",
      body: "Your account is ready. You can shop, book services and request quotations.",
      link: "/account",
    });
    await audit(sql, { actorId: user!.id, actorKind: "user", action: "auth.google_account_created", targetType: "user", targetId: user!.id, before: null, after: { email: claims.email } });
    return user!.id;
  });
}
