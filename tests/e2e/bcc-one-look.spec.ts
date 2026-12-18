import { test as base, expect, type BrowserContext } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

const PORT = process.env.E2E_PORT || 3100;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

// BCC host: learner and admin pages share one set of primitives (title, card, button, tab, field).
// BGC pages are covered in bgc-shell-header.spec.ts and must not pick these up.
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
const url = (p: string) => `http://${HOST}:${PORT}${p}`;
const signIn = async (context: BrowserContext, key: string) => {
  const c = sessionCookie(USERS.find((x: { key: string }) => x.key === key));
  await context.addCookies([
    { name: c.name, value: c.value, url: `http://${HOST}:${PORT}` },
    { name: "program-override", value: "atg", url: `http://${HOST}:${PORT}` },
  ]);
};
test.beforeEach(async ({ request }) => { await request.get(`${STUB}/__reset`); });

const COBALT = "rgb(0, 72, 255)";

for (const [who, path] of [["student", "/dashboard/settings"], ["admin", "/dashboard/admin"]] as const) {
  test.describe(`${who} ${path}`, () => {
    test.beforeEach(async ({ context }) => { await signIn(context, who); });

    test("header search box is square like the nav", async ({ page }) => {
      await page.goto(url(path));
      await expect(page.locator(".bcc-app-hdr")).toBeVisible();
      await expect(page.locator(".bcc-app-hdr button.panel").first()).toHaveCSS("border-radius", "2px");
    });

    test("no rounded or shadowed generic cards in the page body", async ({ page }) => {
      await page.goto(url(path));
      await expect(page.locator("#dashboard-main")).toBeVisible();
      const bad = await page.locator("#dashboard-main").evaluate((root) => {
        const out: string[] = [];
        for (const el of Array.from(root.querySelectorAll<HTMLElement>("[class*='rounded-'], [class*='shadow-'], .panel"))) {
          if (el.matches(".rounded-full, [role='menu'], [role='dialog'], .absolute, .fixed")) continue;
          const cs = getComputedStyle(el);
          if (cs.borderTopLeftRadius !== "0px" && cs.borderTopLeftRadius !== "2px") out.push(`${el.className} radius ${cs.borderTopLeftRadius}`);
          if (cs.boxShadow !== "none" && !cs.boxShadow.includes("inset")) out.push(`${el.className} shadow`);
        }
        return out;
      });
      expect(bad).toEqual([]);
    });
  });
}

test("page title is one treatment: condensed caps in cobalt", async ({ page, context }) => {
  await signIn(context, "student");
  await page.goto(url("/dashboard/settings"));
  const h1 = page.locator("#dashboard-main h1").first();
  await expect(h1).toHaveCSS("text-transform", "uppercase");
  await expect(h1).toHaveCSS("color", COBALT);
});

test("SegmentedTabs wear the header nav style on admin pages (mono caps, square, no shadow)", async ({ page, context }) => {
  await signIn(context, "admin");
  await page.goto(url("/dashboard/admin?tab=course-progress"));
  const tab = page.locator("[data-seg-tabs] a, [data-seg-tabs] button").first();
  await expect(tab).toBeVisible();
  await expect(tab).toHaveCSS("text-transform", "uppercase");
  await expect(tab).toHaveCSS("border-radius", "0px");
  await expect(tab).toHaveCSS("box-shadow", "none");
});

for (const who of ["student", "admin"] as const) {
  test(`${who} header at 390: logo, search icon and avatar share one row, nav sits under it`, async ({ page, context }) => {
    await signIn(context, who);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url(who === "admin" ? "/dashboard/admin" : "/dashboard"));
    const logo = page.locator(".bcc-app-hdr-logo");
    const search = page.getByRole("button", { name: "Search", exact: true });
    const nav = page.locator(".bcc-app-hdr-nav");
    await expect(search).toBeVisible();
    await expect(page.locator(".bcc-search-wide")).toBeHidden();
    const [l, s, n] = await Promise.all([logo.boundingBox(), search.boundingBox(), nav.boundingBox()]);
    expect(Math.abs(l!.y + l!.height / 2 - (s!.y + s!.height / 2))).toBeLessThan(8);
    expect(n!.y).toBeGreaterThan(s!.y + s!.height - 1);
    expect(s!.width).toBeGreaterThanOrEqual(44);
    expect(s!.height).toBeGreaterThanOrEqual(44);
    await expect(search).toHaveCSS("border-radius", "2px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await search.click();
    await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
  });
}
