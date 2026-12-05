import { expect, test } from "@playwright/test";

/** The script policy must block nothing BMTech itself serves, on public, auth and app pages. */
const PAGES = ["/", "/company", "/shop", "/services", "/providers", "/knowledge", "/login", "/register", "/forgot-password", "/search?q=knee"];

test("every page carries a nonce-based script policy and nothing is blocked", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => { if (/Content.Security.Policy|Refused to (execute|load|apply)/i.test(m.text())) violations.push(m.text()); });
  page.on("pageerror", (e) => violations.push(e.message));
  const nonces = new Set<string>();
  for (const path of PAGES) {
    const res = await page.goto(path, { waitUntil: "networkidle" });
    const csp = res!.headers()["content-security-policy"] ?? "";
    expect(csp, path).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp, path).toContain("object-src 'none'");
    expect(csp, path).toContain("frame-ancestors 'none'");
    expect(csp, path).not.toContain("'unsafe-eval'");
    nonces.add(csp.match(/'nonce-([^']+)'/)![1]);
    // Client navigation works, i.e. the framework's scripts ran.
    expect(await page.evaluate(() => typeof (window as unknown as { next?: unknown }).next)).toBe("object");
  }
  expect(nonces.size, "a fresh nonce per request").toBe(PAGES.length);
  expect(violations).toEqual([]);
});

test("injected markup can't run script (inline handler, the classic XSS vector)", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const d = document.createElement("div");
    d.innerHTML = '<img src="/does-not-exist.png" onerror="window.__injected = true">';
    document.body.appendChild(d);
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __injected?: boolean }).__injected)).toBeUndefined();
});
