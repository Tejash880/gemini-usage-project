import { test, expect } from "@playwright/test";

test("landing page loads and links to signup and pricing", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /actually profitable/i })).toBeVisible();
  await page.getByRole("link", { name: /start free/i }).click();
  await expect(page).toHaveURL(/\/signup/);
  await expect(page.getByRole("heading", { name: /create your account/i })).toBeVisible();
});

test("public routes render cleanly without errors", async ({ page }) => {
  for (const path of ["/login", "/signup", "/reset", "/privacy", "/terms", "/offline"]) {
    const res = await page.goto(path);
    expect(res?.status()).toBeLessThan(400);
  }
});

test("black-box: all protected app routes redirect unauthenticated users to /login", async ({ page }) => {
  const protectedRoutes = [
    "/dashboard",
    "/trades",
    "/trades/new",
    "/playbooks",
    "/import",
    "/connections",
    "/reports",
    "/progress",
    "/notebook",
    "/assistant",
    "/settings",
  ];
  for (const route of protectedRoutes) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login/);
  }
});

test("black-box: protected API endpoints enforce auth and webhook/ea contracts", async ({ request }) => {
  expect((await request.get("/api/brokers/connections")).status()).toBe(401);
  expect((await request.post("/api/brokers/connections", { data: {} })).status()).toBe(401);
  expect((await request.get("/api/brokers/ea?connectionId=not-a-uuid")).status()).toBe(401);
  expect((await request.post("/api/trades/import", { data: {} })).status()).toBe(401);
  expect((await request.get("/api/account/export")).status()).toBe(401);
  expect((await request.post("/api/brokers/webhook", { data: {} })).status()).toBe(401);
  expect(
    (
      await request.post("/api/brokers/webhook", {
        headers: { "x-edgelog-token": "invalid-token-blackbox" },
        data: { trades: [] },
      })
    ).status()
  ).toBe(401);
  const cal = await request.get("/api/market/calendar");
  expect(cal.status()).toBe(200);
  const calJson = await cal.json();
  expect(Array.isArray(calJson.events)).toBe(true);
});
