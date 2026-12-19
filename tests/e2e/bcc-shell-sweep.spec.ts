import { test as base, expect } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

const PORT = process.env.E2E_PORT || 3100;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

// BCC host, step 4: remaining learner pages share the BCC shell. BGC is covered in bgc-shell-header.spec.ts.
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
const signIn = async (context: import("@playwright/test").BrowserContext) => {
  const c = sessionCookie(USERS.find((x: { key: string }) => x.key === "student"));
  await context.addCookies([{ name: c.name, value: c.value, url: `http://${HOST}:${PORT}` }]);
};
test.beforeEach(async ({ request }) => { await request.get(`${STUB}/__reset`); });

test.describe("signed in", () => {
  test.beforeEach(async ({ context }) => { await signIn(context); });

  for (const path of ["/dashboard/settings", "/dashboard/resources"]) {
    test(`${path} has the compact header and no left rail`, async ({ page }) => {
      await page.goto(url(path));
      await expect(page.locator(".bcc-app-hdr")).toBeVisible();
      await expect(page.locator("[data-bcc-flat]")).toHaveCount(1);
      await expect(page.locator("aside")).toHaveCount(0);
    });
  }

  test("event pages use the compact app header", async ({ page }) => {
    await page.goto(url("/events/e2e-ai-basics"));
    await expect(page.locator(".bcc-app-hdr")).toBeVisible();
    await expect(page.locator(".bcc-hdr-utility, .bcc-hdr")).toHaveCount(0);
  });

  test("404 uses the compact header and points back to My courses", async ({ page }) => {
    await page.goto(url("/nope-xyz"));
    await expect(page.locator(".bcc-app-hdr")).toBeVisible();
    await expect(page.getByRole("link", { name: "Go to my courses" })).toHaveAttribute("href", "/dashboard");
  });
});

test.describe("signed out", () => {
  test("404 keeps the marketing nav and points home", async ({ page }) => {
    await page.goto(url("/nope-xyz"));
    await expect(page.locator(".bcc-app-hdr")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
  });
});
