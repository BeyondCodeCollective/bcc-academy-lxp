import { test as base, expect } from "@playwright/test";

const OPEN_PORT = process.env.E2E_LAUNCHED_PORT || 3101;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

// learn.wearebcc.org is the one Learn address: signed out, "/" is the public Learn page (live
// sessions, then video series), and the old /events and /library index URLs land on its sections.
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
const open = (p: string) => `http://${HOST}:${OPEN_PORT}${p}`;
test.beforeEach(async ({ request }) => { await request.get(`${STUB}/__reset`); });

test("signed-out / is the public Learn page, URL unchanged", async ({ page }) => {
  await page.goto(open("/"));
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Take a seat, or press play.");
  await expect(page.locator("section#live")).toBeVisible();
  await expect(page.locator("section#on-demand")).toBeVisible();
  const order = await page.locator("main section").evaluateAll((els) => els.map((e) => e.id));
  expect(order).toEqual(["live", "on-demand"]);
  await expect(page.getByRole("link", { name: "Sign up" }).first()).toHaveAttribute("href", "/signup");
  // The hero carries no auth buttons; the header has them. On phones Sign in lives in the Menu overlay.
  await expect(page.locator("[data-learn-hero] a")).toHaveCount(0);
  if ((page.viewportSize()?.width ?? 0) >= 900) {
    await expect(page.getByRole("link", { name: "Sign in" }).first()).toHaveAttribute("href", "/login");
  }
  await expect(page.locator(".bcc-hdr")).toBeVisible();
  await expect(page.locator(".bcc-ftr")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the old events and library index URLs land on Learn sections", async ({ page }) => {
  await page.goto(open("/events"));
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/#live");
  await page.goto(open("/library"));
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/#on-demand");
});

test("the header Learn link and logo stay on this host", async ({ page }) => {
  await page.goto(open("/"));
  await expect(page.locator(".bcc-hdr-nav a.bcc-hdr-link", { hasText: /^Learn$/ })).toHaveAttribute("href", "/");
});

test("the video series is a multi-column grid on desktop and one column on a phone", async ({ page }) => {
  const cols = () => page.locator("section#on-demand [data-bcc-board]").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(open("/"));
  expect(await cols()).toBe(4);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await cols()).toBe(1);
});
