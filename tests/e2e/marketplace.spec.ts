import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Provider journey through the real UI, against a fresh embedded database:
 * apply → admin confirms the licence rule, verifies the licence with evidence and the provider →
 * service approved → customer finds and tries to book. Needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD
 * (an account made with `npm run db:create-admin`). Payment keys are deliberately absent, so booking
 * must stop with an honest "not configured" message, never a fake success.
 */
const ADMIN = { email: process.env.E2E_ADMIN_EMAIL ?? "", password: process.env.E2E_ADMIN_PASSWORD ?? "" };
const tag = Date.now().toString(36);
const PROVIDER = { name: `Amani Physio ${tag}`, email: `provider-${tag}@example.test`, password: `Provider-${tag}-pass!` };
const CUSTOMER = { name: "Wanjiru Test", email: `customer-${tag}@example.test`, password: `Customer-${tag}-pass!` };
const SERVICE = `Knee rehabilitation session ${tag}`;
const pdf = { name: "licence.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% e2e licence\n%%EOF") };

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.skip(({ isMobile }) => isMobile, "Journey runs once, on desktop");
test.skip(!ADMIN.email || !ADMIN.password, "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD");

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
};

async function session(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  return { page, errors: errorsOf(page), close: () => ctx.close() };
}

async function register(page: Page, who: { name: string; email: string; password: string }, next: string) {
  await page.goto(`/register?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Full name").fill(who.name);
  await page.getByLabel("Email", { exact: true }).fill(who.email);
  await page.getByLabel("Password", { exact: true }).fill(who.password);
  await page.getByLabel(/I agree/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((u) => u.pathname === next);
}

async function login(page: Page, who: { email: string; password: string }, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email", { exact: true }).fill(who.email);
  await page.getByLabel("Password", { exact: true }).fill(who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => u.pathname === next);
}

test("signed-out visitors can't reach admin, provider pages or exports", async ({ page, request }) => {
  await page.goto("/admin/settings");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/provider/services");
  await expect(page).toHaveURL(/\/login/);
  expect((await request.get("/api/admin/reports/orders")).status()).toBe(401);
});

test("provider applies, admin verifies, service goes live, customer can't pay without configured payments", async ({ browser }) => {
  // 1. Provider applies with a licence.
  const provider = await session(browser);
  await register(provider.page, PROVIDER, "/join/provider");
  const p = provider.page;
  await p.getByLabel("Name shown to customers").fill(PROVIDER.name);
  await p.getByLabel("Legal name").fill(PROVIDER.name);
  await p.getByLabel("Profession", { exact: true }).selectOption({ label: "Physiotherapist (licence required)" });
  await p.getByLabel("Phone", { exact: true }).fill("0722000111");
  await p.getByLabel("Town or city").fill("Nairobi");
  await p.getByLabel("About you").fill("Sports and post-operative physiotherapy for adults, with home visits in Nairobi.");
  await p.getByLabel("Regulator (as printed on the licence)").fill("Physiotherapy Council of Kenya");
  await p.getByLabel("Professional registration number").fill(`PCK-${tag}`);
  await p.getByLabel("Licence document").setInputFiles(pdf);
  const year = new Date().getFullYear();
  await p.getByLabel("Issued on").fill(`${year - 1}-01-01`);
  await p.getByLabel("Expires on").fill(`${year + 1}-12-31`);
  await p.getByRole("button", { name: "Submit for verification" }).click();
  await p.waitForURL(/\/provider/);
  await expect(p.getByText("Application received.")).toBeVisible();

  // Not public yet.
  const anon = await session(browser);
  await anon.page.goto("/providers");
  await expect(anon.page.getByText(PROVIDER.name)).toHaveCount(0);

  // 2. Admin confirms the rule, verifies the licence with evidence, then the provider.
  const admin = await session(browser);
  const a = admin.page;
  await login(a, ADMIN, "/admin/providers");
  const rule = a.locator("details", { hasText: "Physiotherapist" });
  await rule.locator("summary").click();
  await rule.getByRole("button", { name: "Confirm rule" }).click();
  await expect(rule.getByText("Licence rule confirmed.")).toBeVisible();
  await a.getByRole("link", { name: PROVIDER.name }).click();
  await a.getByLabel("Where you checked").fill("Physiotherapy Council of Kenya online register");
  await a.getByLabel("What you found").fill(`Listed as active, number PCK-${tag}, valid to end of ${year + 1}.`);
  await a.getByRole("button", { name: "Verify licence" }).click();
  // The verify form disappears once the licence is decided; the evidence line replaces it.
  await expect(a.getByText(/Checked via Physiotherapy Council of Kenya online register/)).toBeVisible();
  await a.getByRole("button", { name: "Record decision" }).click();
  await expect(a.getByText("Decision saved.")).toBeVisible();

  // 3. Provider adds a service and opening hours; admin approves the service.
  await p.goto("/provider/services/new");
  await p.getByLabel("Category", { exact: true }).selectOption({ label: "Physiotherapy" });
  await p.getByLabel("Service name").fill(SERVICE);
  await p.getByLabel("Description", { exact: true }).fill("A 60-minute assessment and exercise session after knee injury or surgery.");
  await p.getByLabel("Price (KES)").fill("2500");
  await p.getByLabel("Town", { exact: true }).fill("Nairobi");
  await p.getByRole("button", { name: "Submit for review" }).click();
  await expect(p.getByText("Saved and sent for review.")).toBeVisible();
  await p.goto("/provider/availability");
  for (const day of ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) await p.getByLabel(day, { exact: true }).check();
  await p.getByRole("button", { name: "Save opening hours" }).click();
  await expect(p.getByRole("status").or(p.getByText(/saved/i)).first()).toBeVisible();

  await a.goto("/admin/services");
  const card = a.locator("section, div").filter({ hasText: SERVICE }).filter({ has: a.getByRole("button", { name: "Record decision" }) }).last();
  await card.getByRole("button", { name: "Record decision" }).click();
  await expect(a.getByText("No services waiting for review.")).toBeVisible();

  // 4. Unpaid providers stay hidden (approved $10/month model). Payments aren't configured here, so the admin
  // switches the requirement off in Settings to continue; that also exercises the setting.
  await anon.page.goto("/providers");
  await expect(anon.page.getByRole("link", { name: new RegExp(PROVIDER.name) })).toHaveCount(0);
  await a.goto("/admin/settings");
  await a.getByLabel("Providers need a subscription to be listed").selectOption("false");
  await a.getByRole("button", { name: "Save settings" }).click();
  await expect(a.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();

  // 5. Public: profile shows the verified licence; service is bookable.
  await anon.page.goto("/providers");
  await anon.page.getByRole("link", { name: new RegExp(PROVIDER.name) }).click();
  await expect(anon.page.getByText(`PCK-${tag}`)).toBeVisible();
  await expect(anon.page.getByText("Physiotherapy Council of Kenya")).toBeVisible();
  await anon.page.goto(`/search?q=${encodeURIComponent("Knee rehabilitation")}`);
  await anon.page.getByRole("link", { name: new RegExp(SERVICE) }).click();
  await expect(anon.page.getByRole("link", { name: "Sign in to book" })).toBeVisible();

  // 5. Customer picks a slot; without payment keys the booking must stop honestly.
  const customer = await session(browser);
  const c = customer.page;
  const servicePath = new URL(anon.page.url()).pathname;
  await register(c, CUSTOMER, servicePath);
  await c.locator("label:has(input[name=startsAt])").first().click();
  await c.getByRole("button", { name: /Book and pay/ }).click();
  await expect(c.getByText(/Payments are not configured yet/)).toBeVisible();
  await c.goto("/account/bookings");
  await expect(c.getByText(/Booking .* paid/i)).toHaveCount(0);

  for (const s of [provider, anon, admin, customer]) {
    expect(s.errors).toEqual([]);
    await s.close();
  }
});

test("admin operations screens render and export CSV", async ({ browser }) => {
  const admin = await session(browser);
  const a = admin.page;
  await login(a, ADMIN, "/admin");
  await expect(a.getByRole("heading", { name: "Overview" })).toBeVisible();
  for (const [path, heading] of [["/admin/settings", "Settings"], ["/admin/team", "Admin team"], ["/admin/content", "Banners & featured"], ["/admin/analytics", "Analytics"], ["/admin/finance", "Finance"], ["/admin/bookings", "Bookings"],
    ["/admin/support", "Support desk"], ["/admin/customers", "Customers"], ["/admin/reviews", "Reviews"]]) {
    await a.goto(path);
    await expect(a.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  await a.goto("/admin/settings");
  // Proposed rates are seeded inactive; a Super Admin sees Activate, nothing is live by default.
  await expect(a.getByRole("button", { name: "Activate" }).first()).toBeVisible();
  const csv = await a.request.get("/api/admin/reports/monthly");
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect((await csv.text()).split("\r\n")[0]).toContain("platform_income");
  expect(admin.errors).toEqual([]);
  await admin.close();
});
