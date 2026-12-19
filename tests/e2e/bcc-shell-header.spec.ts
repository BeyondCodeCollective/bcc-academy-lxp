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

  test("admins get a plain Admin link and one tab row on admin pages", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.goto(open("/library"));
    expect(await links(page)).toEqual(["My courses", "Library", "Events", "Admin"]);
    const admin = page.locator(".bcc-app-hdr-nav").getByRole("link", { name: "Admin", exact: true });
    await expect(page.locator(".bcc-app-hdr [data-admin-menu]")).toHaveCount(0);
    await expect(admin).not.toHaveAttribute("aria-current", "page");
    await expect(page.locator(".bcc-admin-bar")).toHaveCount(0);
    await admin.click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);
    await expect(admin).toHaveAttribute("aria-current", "page");
    // One row: tabs, then Manage at the right end.
    const tabs = page.getByRole("navigation", { name: "Admin" }).getByRole("link");
    expect((await tabs.allTextContents()).slice(0, 3)).toEqual(["Today", "People", "Analytics"]);
    await expect(tabs.first()).toHaveAttribute("aria-current", "page");
    await expect(page.getByText(/admin mode|back to learning/i)).toHaveCount(0);
    const manage = page.locator(".bcc-admin-bar [data-admin-manage] > button");
    await expect(manage).toBeVisible();
    // Manage opens a menu of builder and intake items, closes on Escape.
    await manage.click();
    const names = await page.getByRole("menu").getByRole("menuitem").allTextContents();
    expect(names).toContain("Course builder");
    expect(names).toContain("Event manager");
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(["Today", "People", "Analytics", "Events", "Library", "Admin"]).not.toContain(n);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    // People tab underlines on its own URL.
    await tabs.nth(1).click();
    await expect(page).toHaveURL(/tab=students/);
    await expect(tabs.nth(1)).toHaveAttribute("aria-current", "page");
    await page.getByRole("link", { name: "Events" }).first().click();
    await expect(page).toHaveURL(/\/events/);
    await expect(admin).not.toHaveAttribute("aria-current", "page");
  });

  test("admin tab row keeps the same x and width on every tab, with at most two nav rows", async ({ page, context }) => {
    await signInAs(context, "super");
    for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      const hrefs = ["/dashboard/admin", "/dashboard/admin?tab=students", "/dashboard/admin?tab=attendance", "/dashboard/admin/mvp"];
      const boxes: { x: number; width: number; bodyX: number }[] = [];
      for (const href of hrefs) {
        await page.goto(open(href));
        const row = page.locator(".bcc-admin-bar-row");
        await expect(row).toBeVisible();
        const b = (await row.boundingBox())!;
        const body = (await page.locator("[data-admin-frame] > :not(.bcc-admin-bar)").first().boundingBox())!;
        boxes.push({ x: b.x, width: b.width, bodyX: body.x });
        // Header plus the admin row: no third navigation strip under the tab row.
        await expect(page.locator("[data-admin-frame] [data-seg-tabs]")).toHaveCount(href.includes("attendance") ? 1 : 0);
      }
      for (const b of boxes) {
        expect(b.x).toBeCloseTo(boxes[0].x, 0);
        expect(b.width).toBeCloseTo(boxes[0].width, 0);
        expect(b.bodyX).toBeCloseTo(boxes[0].x, 0);
      }
    }
  });

  test("admin row at phone width: tabs scroll, Manage stays as an icon button", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(open("/dashboard/admin"));
    const manage = page.locator(".bcc-admin-bar [data-admin-manage] > button");
    await expect(manage).toHaveAttribute("aria-label", "Manage");
    await expect(manage.locator(".bcc-manage-label").first()).toBeHidden();
    const box = await manage.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    await manage.click();
    const panel = await page.getByRole("menu").boundingBox();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(390);
  });

  test("students see no Admin link", async ({ page, context }) => {
    await signInAs(context, "student");
    await page.goto(open("/library"));
    expect(await links(page)).toEqual(["My courses", "Library", "Events"]);
  });
});
