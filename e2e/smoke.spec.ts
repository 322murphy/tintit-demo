import { test, expect, type Page } from "@playwright/test";

const PASSWORD = "TintIt!demo2026";

async function noErrorBoundary(page: Page) {
  await expect(page.locator("text=Application error")).toHaveCount(0);
  await expect(page.locator("text=Unhandled Runtime Error")).toHaveCount(0);
}

async function staffLogin(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe("public website", () => {
  for (const path of ["/", "/automotive-window-tint", "/films", "/visualizer", "/pricing", "/faq", "/contact", "/gallery", "/reviews", "/warranty", "/privacy-policy"]) {
    test(`renders ${path}`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBeLessThan(400);
      await expect(page.locator("h1").first()).toBeVisible();
      await noErrorBoundary(page);
    });
  }

  test("unknown pages return the branded 404", async ({ page }) => {
    const res = await page.goto("/this-page-does-not-exist");
    expect(res?.status()).toBe(404);
  });

  test("admin requires sign-in", async ({ page }) => {
    await page.goto("/admin/customers");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("staff app", () => {
  test("owner can sign in and reach every main section", async ({ page }) => {
    await staffLogin(page, "owner@tintit.example");
    await expect(page).toHaveURL(/\/admin/);
    for (const path of ["/admin", "/admin/customers", "/admin/leads", "/admin/estimates", "/admin/calendar", "/admin/jobs", "/admin/production", "/admin/invoices", "/admin/inventory", "/admin/reports", "/admin/settings"]) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBeLessThan(400);
      await noErrorBoundary(page);
    }
  });

  test("installer role cannot open financial pages", async ({ page }) => {
    await staffLogin(page, "installer@tintit.example");
    await expect(page).toHaveURL(/\/installer/);
    await page.goto("/admin/invoices");
    await expect(page).toHaveURL(/forbidden|installer/);
  });

  test("wrong password is rejected with a generic message", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("owner@tintit.example");
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toContainText("don’t match");
  });
});
