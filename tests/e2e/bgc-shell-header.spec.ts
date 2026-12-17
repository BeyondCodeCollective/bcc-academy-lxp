import { test as base, expect } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

const PORT = process.env.E2E_PORT || 3100;
const OPEN_PORT = process.env.E2E_LAUNCHED_PORT || 3101;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

// BGC host: pages keep their own header. The BCC app header must never appear, signed in or out.
// BCC is covered separately in bcc-shell-header.spec.ts.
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
const closed = (p: string) => `http://${HOST}:${PORT}${p}`;
const open = (p: string) => `http://${HOST}:${OPEN_PORT}${p}`;
const signIn = async (context: import("@playwright/test").BrowserContext) => {
  const c = sessionCookie(USERS.find((x: { key: string }) => x.key === "student"));
  await context.addCookies([{ name: c.name, value: c.value, url: `http://${HOST}:${PORT}` }]);
};
test.beforeEach(async ({ request, context }) => {
  await request.get(`${STUB}/__reset`);
  await signIn(context);
});

test("signed-in landing page keeps the BGC layout: no BCC app header", async ({ page }) => {
  await page.goto(closed("/bcc/e2e-bgc-landing"));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Build your first project");
  await expect(page.locator(".bcc-app-hdr, .bcc-hdr, [data-events-skin='bcc']")).toHaveCount(0);
});

test("signed-in session page keeps the BGC layout: no BCC app header", async ({ page }) => {
  await page.goto(closed("/dashboard/track/mass/1"));
  await expect(page.locator(".bcc-app-hdr, .bcc-hdr, [data-events-skin='bcc']")).toHaveCount(0);
});

test("settings and 404 keep the BGC layout: no BCC skin or flat shell", async ({ page }) => {
  await page.goto(closed("/dashboard/settings"));
  await expect(page.locator(".bcc-app-hdr, .bcc-hdr, [data-events-skin='bcc'], [data-bcc-flat]")).toHaveCount(0);
  await page.goto(closed("/nope-xyz"));
  await expect(page.locator(".bcc-app-hdr, .bcc-hdr, [data-events-skin='bcc'], [data-bcc-flat]")).toHaveCount(0);
});
