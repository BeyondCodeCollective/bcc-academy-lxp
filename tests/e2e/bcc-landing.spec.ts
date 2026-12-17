import { test as base, expect } from "@playwright/test";

const PORT = process.env.E2E_PORT || 3100;

// BCC host: event landing pages render in the BCC shell. BGC is covered separately in bgc-landing.spec.ts.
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

test("landing page wears the BCC shell: header, cream ground, display headline, square flat card", async ({ page }) => {
  await page.goto(url("/bcc/e2e-platform-landing"));
  const root = page.locator("[data-bcc-landing]");
  await expect(root).toBeVisible();
  await expect(root.locator(".bcc-hdr")).toBeVisible();
  await expect(root.getByRole("heading", { level: 1 })).toContainText("Build your first project");
  await expect(root.getByRole("heading", { level: 1 })).toHaveCSS("text-transform", "uppercase");
  await expect(root).toHaveCSS("background-color", "rgb(255, 253, 247)");
  const card = root.locator("#signup");
  await expect(card).toHaveCSS("border-radius", "0px");
  await expect(card).toHaveCSS("box-shadow", "none");
  await expect(root.locator(".bcc-lp-band")).toContainText("Free and live");
});

test("program-owned landing page still redirects to its program path on the BCC host", async ({ page }) => {
  await page.goto(url("/bcc/e2e-landing"));
  await expect(page).toHaveURL(/\/atg\/e2e-landing$/);
  await expect(page.locator("[data-bcc-landing]")).toBeVisible();
});
