import { test as base, expect } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

const PORT = process.env.E2E_PORT || 3100;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

// BCC host (learn.wearebcc.org mapped to the local server): course and session pages use the BCC shell
// and the new session layout. BGC is covered separately in bgc-session.spec.ts.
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
test.beforeEach(async ({ request, context }) => {
  await request.get(`${STUB}/__reset`);
  const c = sessionCookie(USERS.find((x: { key: string }) => x.key === "student"));
  await context.addCookies([{ name: c.name, value: c.value, url: `http://${HOST}:${PORT}` }]);
});
const url = (p: string) => `http://${HOST}:${PORT}${p}`;

test("session page: strip, display title, topic chips, details row, no left rail", async ({ page }) => {
  await page.goto(url("/dashboard/track/mass/1"));
  const root = page.locator("[data-bcc-session]");
  await expect(root).toBeVisible();
  await expect(root.locator("[data-bcc-strip] a[aria-current='step']")).toHaveText("S1");
  await expect(root.locator("[data-bcc-strip] a")).toHaveCount(8);
  await expect(root.getByRole("heading", { level: 1 })).toHaveCSS("text-transform", "uppercase");
  await expect(root.locator("[data-bcc-topics]")).toContainText("Covers:");
  await expect(root.locator("[data-bcc-session-row]")).toBeVisible();
  await expect(page.locator(".js-sidebar")).toHaveCount(0);
  await expect(page.locator(".bcc-app-hdr")).toBeVisible();
});

test("video is full width with the details row under it, on desktop and phones", async ({ page }) => {
  await page.goto(url("/dashboard/track/mass/1"));
  const frame = await page.locator("#session").boundingBox();
  const row = await page.locator("[data-bcc-session-row]").boundingBox();
  const root = await page.locator("[data-bcc-session]").boundingBox();
  expect(frame && row && root).toBeTruthy();
  expect(row!.y).toBeGreaterThan(frame!.y + frame!.height - 1);
  expect(frame!.width).toBeGreaterThan(row!.width - 2);
  expect(frame!.width).toBeGreaterThan(root!.width * 0.8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("the full session text stays reachable behind More", async ({ page }) => {
  await page.goto(url("/dashboard/track/mass/1"));
  const more = page.locator("[data-bcc-session-description] details");
  await expect(more).toHaveCount(1);
  await more.locator("summary").click();
  await expect(more).toContainText("A lot of people have talent. Not everyone knows how to communicate it.");
});

test("the strip links to the other sessions", async ({ page }) => {
  await page.goto(url("/dashboard/track/mass/1"));
  await page.locator("[data-bcc-strip] a", { hasText: "S2" }).click();
  await expect(page).toHaveURL(/\/dashboard\/track\/mass\/2$/);
  await expect(page.locator("[data-bcc-strip] a[aria-current='step']")).toHaveText("S2");
});

test("course overview uses the same shell without the rail", async ({ page }) => {
  await page.goto(url("/dashboard/track/mass"));
  await expect(page.locator("[data-bcc-flat]")).toHaveCount(1);
  await expect(page.locator(".js-sidebar")).toHaveCount(0);
  await expect(page.locator("[data-course-overview] h1")).toHaveCSS("text-transform", "uppercase");
});
