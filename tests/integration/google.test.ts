import { beforeAll, describe, expect, it } from "vitest";
import { asService, one } from "@/server/db";
import { finishGoogle, resolveGoogleUser, startGoogle } from "@/server/auth/google";
import { makeUser, uniq } from "../helpers/fixtures";

beforeAll(() => {
  process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  process.env.NEXT_PUBLIC_SITE_URL = "https://bm.example.test";
});

const jwt = (claims: Record<string, unknown>) =>
  ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");

function tokenFetch(claims: Record<string, unknown>, seen?: { body?: URLSearchParams }) {
  return (async (_url: string, init: RequestInit) => {
    if (seen) seen.body = init.body as URLSearchParams;
    return new Response(JSON.stringify({ id_token: jwt(claims) }), { status: 200 });
  }) as unknown as typeof fetch;
}

function begin(next = "/cart") {
  const s = startGoogle(next);
  const saved = JSON.parse(s.cookie) as { state: string; nonce: string; verifier: string };
  return { ...s, saved };
}

const good = (nonce: string, extra: Record<string, unknown> = {}) => ({
  iss: "https://accounts.google.com",
  aud: process.env.GOOGLE_CLIENT_ID,
  exp: Math.floor(Date.now() / 1000) + 300,
  nonce,
  sub: `g-${uniq()}`,
  email: `G-${uniq()}@Example.test`,
  email_verified: true,
  name: "Wanjiru Kamau",
  ...extra,
});

describe("Google sign-in flow", () => {
  it("builds a PKCE authorization URL with the right redirect", () => {
    const { url } = begin();
    const u = new URL(url);
    expect(u.origin).toBe("https://accounts.google.com");
    expect(u.searchParams.get("redirect_uri")).toBe("https://bm.example.test/auth/google/callback");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("scope")).toBe("openid email profile");
  });

  it("exchanges the code with the verifier and returns checked claims", async () => {
    const { cookie, saved } = begin("/cart");
    const seen: { body?: URLSearchParams } = {};
    const out = await finishGoogle({ code: "abc", state: saved.state }, cookie, tokenFetch(good(saved.nonce), seen));
    expect(seen.body?.get("code_verifier")).toBe(saved.verifier);
    expect(out.next).toBe("/cart");
    expect(out.claims.email).toMatch(/^g-.*@example\.test$/);
  });

  it("rejects a wrong state, nonce, audience or expired token", async () => {
    const { cookie, saved } = begin();
    await expect(finishGoogle({ code: "c", state: "other" }, cookie, tokenFetch(good(saved.nonce)))).rejects.toThrow(/expired/);
    await expect(finishGoogle({ code: "c", state: saved.state }, undefined, tokenFetch(good(saved.nonce)))).rejects.toThrow(/expired/);
    await expect(finishGoogle({ code: "c", state: saved.state }, cookie, tokenFetch(good("bad")))).rejects.toThrow(/expired/);
    await expect(finishGoogle({ code: "c", state: saved.state }, cookie, tokenFetch(good(saved.nonce, { aud: "x" })))).rejects.toThrow(/another app/);
    await expect(finishGoogle({ code: "c", state: saved.state }, cookie, tokenFetch(good(saved.nonce, { exp: 1 })))).rejects.toThrow(/expired/);
    await expect(finishGoogle({ error: "access_denied" }, cookie)).rejects.toThrow(/cancelled/);
  });
});

describe("resolving the BMTech account", () => {
  it("creates a verified customer once, then reuses it", async () => {
    const claims = { sub: `g-${uniq()}`, email: `new-${uniq()}@example.test`, email_verified: true, name: "Otieno Ouma" };
    const id = await resolveGoogleUser(claims);
    expect(await resolveGoogleUser(claims)).toBe(id);
    const row = await asService((sql) =>
      one<{ full_name: string; verified: boolean; profile: boolean; hash: string }>(
        sql,
        `select full_name, email_verified_at is not null verified, password_hash hash,
           exists(select 1 from customer_profiles where user_id = u.id) profile from users u where id = $1`,
        [id],
      ),
    );
    expect(row).toMatchObject({ full_name: "Otieno Ouma", verified: true, profile: true, hash: "!google" });
  });

  it("links to an existing account with the same email", async () => {
    const user = await makeUser();
    const id = await resolveGoogleUser({ sub: `g-${uniq()}`, email: user.email, email_verified: true });
    expect(id).toBe(user.id);
  });

  it("refuses unverified emails and inactive accounts", async () => {
    await expect(resolveGoogleUser({ sub: "x", email: "a@example.test", email_verified: false })).rejects.toThrow(/verified/);
    const user = await makeUser();
    await asService((sql) => sql.query("update users set status = 'suspended' where id = $1", [user.id]));
    await expect(resolveGoogleUser({ sub: `g-${uniq()}`, email: user.email, email_verified: true })).rejects.toThrow(/not active/);
  });
});
