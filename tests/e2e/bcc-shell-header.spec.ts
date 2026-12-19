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
    await page.goto(open("/library"));
    expect(await links(page)).toEqual(["My courses", "Library", "Events"]);
    await oneNavRow(page);
    await avatar(page).click();
    const item = page.getByRole("menuitem", { name: "Run the academy" });
    await expect(item).toHaveAttribute("href", "/dashboard/admin");
    await item.click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);
  });

  test("admin mode swaps the header: ADMIN tag, tabs in the nav row, Manage and avatar at the right, no learner links or search", async ({ page, context, isMobile }) => {
    test.skip(isMobile, "phone layout is covered by the header menu test");
    await signInAs(context, "super");
    await page.goto(open("/dashboard/admin"));
    await oneNavRow(page);
    await expect(page.locator(".bcc-admin-tag")).toHaveText(/admin/i);
    const tabs = page.getByRole("navigation", { name: "Admin" }).getByRole("link");
    expect((await tabs.allTextContents()).slice(0, 3)).toEqual(["Today", "People", "Analytics"]);
    await expect(tabs.first()).toHaveAttribute("aria-current", "page");
    for (const learner of ["My courses", "Library", "Events"]) {
      await expect(page.locator(".bcc-app-hdr").getByRole("link", { name: learner, exact: true })).toHaveCount(0);
    }
    await expect(page.locator(".bcc-app-hdr input, .bcc-app-hdr .bcc-search-icon, .bcc-app-hdr .bcc-search-wide")).toHaveCount(0);
    const manage = page.locator(".bcc-app-hdr [data-admin-manage] > button");
    await expect(manage).toBeVisible();
    await manage.click();
    const names = await page.getByRole("menu").getByRole("menuitem").allTextContents();
    expect(names).toContain("Course builder");
    expect(names).toContain("Event manager");
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(["Today", "People", "Analytics", "Events", "Library"]).not.toContain(n);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await tabs.nth(1).click();
    await expect(page).toHaveURL(/tab=students/);
    await expect(tabs.nth(1)).toHaveAttribute("aria-current", "page");
  });

  test("mode switch via the avatar menu, both ways", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.goto(open("/dashboard/admin"));
    await avatar(page).click();
    const back = page.getByRole("menuitem", { name: "Go to learner view" });
    await expect(back).toHaveAttribute("href", "/dashboard");
    await back.click();
    await expect(page).not.toHaveURL(/\/dashboard\/admin\?/);
    await page.goto(open("/library"));
    expect(await links(page)).toEqual(["My courses", "Library", "Events"]);
    await avatar(page).click();
    await page.getByRole("menuitem", { name: "Run the academy" }).click();
    await expect(page).toHaveURL(/\/dashboard\/admin/);
  });

  test("Analytics is one page of stacked sections with no switcher", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.goto(open("/dashboard/admin?tab=attendance"));
    await oneNavRow(page);
    await expect(page.locator("[data-seg-tabs]:visible")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Who is showing up" })).toBeVisible();
    for (const h of ["How far learners have got", "What learners say", "Activity and reach"]) {
      await expect(page.getByRole("heading", { name: h })).toBeAttached();
    }
    // Old per-view URLs land on the same stacked page.
    await page.goto(open("/dashboard/admin?tab=insights"));
    await expect(page.getByRole("heading", { name: "Who is showing up" })).toBeVisible();
  });

  test("admin pages share one left edge with the header logo, on every page", async ({ page, context }) => {
    await signInAs(context, "super");
    for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      const edges: number[] = [];
      for (const href of ["/dashboard/admin", "/dashboard/admin?tab=students", "/dashboard/admin?tab=attendance", "/dashboard/admin/mvp"]) {
        await page.goto(open(href));
        const logo = (await page.locator(".bcc-app-hdr-logo").boundingBox())!;
        const body = await page.locator("[data-admin-frame] > *:visible").first().boundingBox();
        expect(body, `${href} frame child`).not.toBeNull();
        edges.push(body!.x);
        expect(body!.x, href).toBeCloseTo(logo.x, 0);
        await oneNavRow(page);
      }
      for (const e of edges) expect(e).toBeCloseTo(edges[0], 0);
    }
  });

  test("admin mode at phone width: tabs and Manage live in the header menu button", async ({ page, context }) => {
    await signInAs(context, "super");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(open("/dashboard/admin"));
    await expect(page.getByRole("navigation", { name: "Admin" })).toBeHidden();
    const menu = page.getByRole("button", { name: "Admin menu" });
    const box = (await menu.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await menu.click();
    const items = await page.getByRole("menu").getByRole("menuitem").allTextContents();
    expect(items.slice(0, 3)).toEqual(["Today", "People", "Analytics"]);
    expect(items).toContain("Course builder");
    const panel = (await page.getByRole("menu").boundingBox())!;
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("students see no run-the-academy item", async ({ page, context }) => {
    await signInAs(context, "student");
    await page.goto(open("/library"));
    expect(await links(page)).toEqual(["My courses", "Library", "Events"]);
    await avatar(page).click();
    await expect(page.getByRole("menuitem", { name: "Run the academy" })).toHaveCount(0);
  });
});
