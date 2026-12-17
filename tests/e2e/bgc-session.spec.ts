import { test as base, expect } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

const PORT = process.env.E2E_PORT || 3100;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

// BGC host: the course and session pages render exactly as before. None of the BCC shell or layout
// may appear. BCC is covered separately in bcc-session.spec.ts.
const HOST = "learn.wearebgc.org";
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

test("session page keeps the original layout: Class block, About this week, left rail", async ({ page }, info) => {
  await page.goto(url("/dashboard/track/mass/1"));
  await expect(page.getByRole("heading", { name: "Class" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "About this week" })).toBeVisible();
  await expect(page.locator("[data-bcc-session], [data-bcc-flat], [data-bcc-strip], [data-bcc-session-card], .bcc-app-hdr")).toHaveCount(0);
  if (info.project.name === "desktop") await expect(page.locator(".js-sidebar")).toHaveCount(1);
});

test("course overview keeps the original shell", async ({ page }) => {
  await page.goto(url("/dashboard/track/mass"));
  await expect(page.locator("[data-bcc-flat], .bcc-app-hdr")).toHaveCount(0);
});
