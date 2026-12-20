import { test as base, expect } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

const PORT = process.env.E2E_PORT || 3100;
const OPEN_PORT = process.env.E2E_LAUNCHED_PORT || 3101;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

// BCC host: one compact app header for every signed-in page; signed out keeps the marketing nav.
// BGC is covered separately in bgc-shell-header.spec.ts. Port 3101 has the Library launched, 3100 does not.
const HOST = "learn.wearebcc.org";
const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(
      (url) => ![HOST, "localhost", "127.0.0.1"].includes(url.hostname) && url.protocol.startsWith("http"),
      (route) => route.abort("blockedbyclient"),
    );
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Playwright fixture use(), not a React hook
    await use(context);
  },
});
test.use({ launchOptions: { args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`] } });
const closed = (p: string) => `http://${HOST}:${PORT}${p}`;
const open = (p: string) => `http://${HOST}:${OPEN_PORT}${p}`;
const signIn = async (context: import("@playwright/test").BrowserContext) => {
  const c = sessionCookie(USERS.find((x: { key: string }) => x.key === "student"));
  await context.addCookies([{ name: c.name, value: c.value, url: `http://${HOST}:${PORT}` }]);
};
test.beforeEach(async ({ request }) => { await request.get(`${STUB}/__reset`); });
const links = (page: import("@playwright/test").Page) => page.locator(".bcc-app-hdr-nav a").allTextContents();

test.describe("signed in", () => {
  test.beforeEach(async ({ context }) => { await signIn(context); });

  test("Library pages use the compact app header", async ({ page }) => {
    await page.goto(open("/library/e2e-series/part-1"));
    await expect(page.locator(".bcc-app-hdr")).toBeVisible();
    await expect(page.locator(".bcc-hdr-utility, .bcc-hdr")).toHaveCount(0);
    expect(await links(page)).toEqual(["Learn"]);
    await expect(page.locator(".bcc-app-hdr-nav a[aria-current='page']")).toHaveCount(0);
  });

  test("event landing page uses the compact app header, no My dashboard button", async ({ page }) => {
    await page.goto(closed("/bcc/e2e-platform-landing"));
    await expect(page.locator("[data-bcc-landing] .bcc-app-hdr")).toBeVisible();
    await expect(page.locator(".bcc-hdr-utility, .bcc-hdr")).toHaveCount(0);
    await expect(page.getByText("My dashboard")).toHaveCount(0);
    // The landing page's black pill buttons must not leak into the header's account button.
    await expect(page.locator(".bcc-app-hdr button").last()).not.toHaveCSS("background-color", "rgb(0, 0, 0)");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Build your first project");
  });

  test("the one Learn link shows on every signed-in page, launched or not", async ({ page }) => {
    await page.goto(open("/dashboard/track/mass/1"));
    expect(await links(page)).toEqual(["Learn"]);
    await page.goto(closed("/dashboard/track/mass/1"));
    expect(await links(page)).toEqual(["Learn"]);
    await page.goto(closed("/bcc/e2e-platform-landing"));
    expect(await links(page)).toEqual(["Learn"]);
    await expect(page.locator(".bcc-app-hdr-nav a")).toHaveAttribute("href", "/dashboard");
  });
});

test.describe("signed out", () => {
  test("Library keeps the marketing nav and the donate bar", async ({ page }) => {
    await page.goto(open("/library/e2e-series/part-1"));
    await expect(page.locator(".bcc-hdr-utility")).toBeVisible();
    await expect(page.locator(".bcc-app-hdr")).toHaveCount(0);
  });

  test("marketing header does not overflow at 390 wide", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const p of [open("/library/e2e-series/part-1"), closed("/bcc/e2e-platform-landing"), closed("/events/e2e-ai-basics")]) {
      await page.goto(p);
      await expect(page.locator(".bcc-hdr")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), p).toBe(true);
      const hdr = await page.locator(".bcc-hdr").boundingBox();
      expect(hdr!.width).toBeLessThanOrEqual(390);
      await expect(page.locator(".bcc-hdr-sub")).toHaveCount(0); // one menu, the Menu button
      await expect(page.locator(".bcc-mm-toggle")).toBeVisible();
    }
  });
});

test.describe("learner and admin modes", () => {
  const signInAs = async (context: import("@playwright/test").BrowserContext, key: string) => {
    const c = sessionCookie(USERS.find((x: { key: string }) => x.key === key));
    await context.addCookies([{ name: c.name, value: c.value, url: `http://${HOST}:${PORT}` }]);
  };
  // Exactly one navigation row per screen: the header's own nav, nothing under it.
  const oneNavRow = async (page: import("@playwright/test").Page) => {
    await expect(page.locator(".bcc-app-hdr")).toHaveCount(1);
    await expect(page.locator(".bcc-admin-bar:visible, [data-admin-tabs]:visible, [data-seg-tabs]:visible")).toHaveCount(0);
    expect(await page.locator("header nav:visible").count()).toBeLessThanOrEqual(1);
  };
  const avatar = (page: import("@playwright/test").Page) => page.locator(".bcc-app-hdr-tools button[aria-haspopup]").last();

  test("learner mode has no Admin link; the avatar menu offers Run the academy", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.goto(open("/library/e2e-series/part-1"));
    expect(await links(page)).toEqual(["Learn"]);
    await oneNavRow(page);
    await avatar(page).click();
    const item = page.getByRole("menuitem", { name: "Run the academy" });
    await expect(item).toHaveAttribute("href", "/dashboard/admin");
    await item.click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);
  });

  test("an admin in Learner view stays there: Learn and the logo keep the view, the menu leads back to admin", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.goto(open("/library/e2e-series/part-1"));
    await expect(page.locator(".bcc-app-hdr-nav a")).toHaveAttribute("href", "/dashboard?view=learner");
    await expect(page.locator(".bcc-app-hdr-logo")).toHaveAttribute("href", "/dashboard?view=learner");
    await avatar(page).click();
    await expect(page.getByRole("menuitem", { name: "Run the academy" })).toHaveAttribute("href", "/dashboard/admin");
  });

  test("admin pages on a BCC host keep the shared LXP layout, not the BCC header", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.goto(open("/dashboard/admin"));
    await expect(page.locator(".bcc-app-hdr")).toHaveCount(0);
    await expect(page.locator("[data-bcc-admin], [data-bcc-learner]")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("students see no run-the-academy item", async ({ page, context }) => {
    await signInAs(context, "student");
    await page.goto(open("/library/e2e-series/part-1"));
    expect(await links(page)).toEqual(["Learn"]);
    await avatar(page).click();
    await expect(page.getByRole("menuitem", { name: "Run the academy" })).toHaveCount(0);
  });
});
