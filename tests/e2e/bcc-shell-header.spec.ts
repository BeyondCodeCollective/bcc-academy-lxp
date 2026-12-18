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
    await page.goto(open("/library"));
    await expect(page.locator(".bcc-app-hdr")).toBeVisible();
    await expect(page.locator(".bcc-hdr-utility, .bcc-hdr")).toHaveCount(0);
    expect(await links(page)).toEqual(["My courses", "Library", "Events"]);
    await expect(page.locator(".bcc-app-hdr-nav a[aria-current='page']")).toHaveText("Library");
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

  test("Library link follows the launch gate on every signed-in page", async ({ page }) => {
    await page.goto(open("/dashboard/track/mass/1"));
    expect(await links(page)).toEqual(["My courses", "Library", "Events"]);
    await page.goto(closed("/dashboard/track/mass/1"));
    expect(await links(page)).toEqual(["My courses", "Events"]);
    await page.goto(closed("/bcc/e2e-platform-landing"));
    expect(await links(page)).toEqual(["My courses", "Events"]);
  });
});

test.describe("signed out", () => {
  test("Library keeps the marketing nav and the donate bar", async ({ page }) => {
    await page.goto(open("/library"));
    await expect(page.locator(".bcc-hdr-utility")).toBeVisible();
    await expect(page.locator(".bcc-app-hdr")).toHaveCount(0);
  });

  test("marketing header does not overflow at 390 wide", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const p of [open("/library"), closed("/bcc/e2e-platform-landing"), closed("/events")]) {
      await page.goto(p);
      await expect(page.locator(".bcc-hdr")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), p).toBe(true);
      const hdr = await page.locator(".bcc-hdr").boundingBox();
      expect(hdr!.width).toBeLessThanOrEqual(390);
      expect(await page.locator(".bcc-hdr-sub").evaluate((el) => el.scrollWidth <= el.clientWidth), `${p} sub nav`).toBe(true);
    }
  });
});

test.describe("admin header", () => {
  const signInAs = async (context: import("@playwright/test").BrowserContext, key: string) => {
    const c = sessionCookie(USERS.find((x: { key: string }) => x.key === key));
    await context.addCookies([{ name: c.name, value: c.value, url: `http://${HOST}:${PORT}` }]);
  };

  test("admins get one Admin menu in the header and no second bar", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.goto(open("/library"));
    expect(await links(page)).toEqual(["My courses", "Library", "Events"]);
    const menuButton = page.locator(".bcc-app-hdr [data-admin-menu] > button");
    await expect(menuButton).toHaveText("Admin");
    await expect(page.locator(".bcc-admin-bar")).toHaveCount(0);
    await expect(menuButton).not.toHaveAttribute("aria-current", "page");
    // Opens on click, lists the sections, closes on Escape and returns focus.
    await menuButton.click();
    await expect(menuButton).toHaveAttribute("aria-expanded", "true");
    const items = page.getByRole("menu", { name: "Admin sections" }).getByRole("menuitem");
    const names = await items.allTextContents();
    expect(names.slice(0, 2)).toEqual(["Overview", "People"]);
    expect(new Set(names).size).toBe(names.length);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(menuButton).toBeFocused();
    // Closes on outside click.
    await menuButton.click();
    await page.locator("body").click({ position: { x: 5, y: 400 } });
    await expect(page.getByRole("menu")).toHaveCount(0);
    // Overview lands on admin, where the menu shows as the active item.
    await menuButton.click();
    await items.first().click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);
    await expect(menuButton).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".bcc-admin-bar")).toHaveCount(0);
    await expect(page.getByText(/admin mode|back to learning/i)).toHaveCount(0);
    await page.getByRole("link", { name: "Events" }).first().click();
    await expect(page).toHaveURL(/\/events/);
    await expect(menuButton).not.toHaveAttribute("aria-current", "page");
  });

  test("admin menu works at phone width without clipping", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(open("/dashboard/admin"));
    await page.locator(".bcc-app-hdr [data-admin-menu] > button").click();
    const panel = await page.getByRole("menu", { name: "Admin sections" }).boundingBox();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(390);
  });

  test("students see no Admin link", async ({ page, context }) => {
    await signInAs(context, "student");
    await page.goto(open("/library"));
    expect(await links(page)).toEqual(["My courses", "Library", "Events"]);
  });
});
