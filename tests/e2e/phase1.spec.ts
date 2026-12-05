import { expect, test, type Page } from "@playwright/test";

const DIVISION_ROUTES = ["/healthcare", "/mobility", "/technology-ai", "/electrical", "/forex-academy", "/knowledge"];

const collectErrors = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return errors;
};

// Since Phase 3 the homepage is the shop front; the company story (hero, divisions, founder) lives at /company.
test("shop front renders without errors", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Orthotics, prosthetics and mobility equipment");
  await expect(page.getByRole("link", { name: /Sell on BMTech/ }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("company page renders hero, divisions and founder without errors", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/company");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("ONE VISION");
  await expect(page.locator("#divisions a")).toHaveCount(6);
  await expect(page.locator("#founder img")).toBeVisible();
  expect(errors).toEqual([]);
});

test("every division page renders with its theme", async ({ page }) => {
  for (const route of DIVISION_ROUTES) {
    await page.goto(route);
    await expect(page.locator(`[data-division="${route.slice(1)}"]`)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("reveal content is visible with reduced motion", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/company");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("[data-reveal]").first()).toBeVisible();
  await context.close();
});

test("mobile menu opens, navigates and closes", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Menu button is hidden on wide screens");
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu).toBeVisible();
  await menu.getByRole("link", { name: "Services", exact: true }).click();
  await expect(page).toHaveURL(/\/services$/);
  await expect(menu).toBeHidden();
});

test("keyboard users can skip to content", async ({ page, isMobile }) => {
  test.skip(isMobile, "Keyboard flow checked on desktop");
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: /skip to/i });
  await expect(skip).toBeFocused();
});

test("about page shows company, founder and qualifications", async ({ page }) => {
  await page.goto("/about");
  await expect(page.getByRole("heading", { level: 1, name: "About BMTech" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bryson Brave Nyungu" })).toBeVisible();
  await expect(page.getByText("Higher National Diploma (HND) in Orthopaedics", { exact: true })).toBeVisible();
  await expect(page.getByText(/not academic qualifications or professional regulatory licences/)).toBeVisible();
});

test("contact details link to phone and email", async ({ page }) => {
  await page.goto("/contact");
  await expect(page.locator('main a[href="tel:+254101509728"]')).toBeVisible();
  await expect(page.locator('main a[href="mailto:bravebryson4@gmail.com"]')).toBeVisible();
  await expect(page.locator('footer a[href="tel:+254101509728"]')).toHaveCount(1);
  await expect(page.locator('main a[href="https://wa.me/254101509728"]')).toBeVisible();
  await expect(page.locator('main a[href="https://www.tiktok.com/@dr_brave_bryson"]')).toBeVisible();
});

test("knowledge hub video loads from YouTube only after play", async ({ page }) => {
  await page.goto("/knowledge");
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("button", { name: /Play video/ }).click();
  await expect(page.locator("iframe")).toHaveAttribute("src", /youtube-nocookie\.com\/embed\/a-lZumNQ61A/);
});

test("platform pages and the healthcare provider network render", async ({ page }) => {
  // The old platform pages now redirect to the working marketplace.
  await page.goto("/marketplace");
  await expect(page).toHaveURL(/\/shop$/);
  await page.goto("/professional-services");
  await expect(page).toHaveURL(/\/services$/);
  await expect(page.getByRole("heading", { level: 1, name: "Book a service" })).toBeVisible();
  await page.goto("/healthcare");
  await expect(page.locator("#providers")).toBeVisible();
  await expect(page.getByText(/qualified and licensed healthcare professionals/)).toBeVisible();
});

test("company page links to the platform layer", async ({ page }) => {
  await page.goto("/company");
  const band = page.locator("section", { has: page.locator("#platform-title") });
  await expect(band.getByRole("link")).toHaveCount(3);
});
