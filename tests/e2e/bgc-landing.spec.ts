import { test as base, expect } from "@playwright/test";

const PORT = process.env.E2E_PORT || 3100;

// BGC host: event landing pages render exactly as before. None of the BCC shell may appear.
// BCC is covered separately in bcc-landing.spec.ts.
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
const url = (p: string) => `http://${HOST}:${PORT}${p}`;

test("landing page keeps the original layout: no BCC shell, header or skin", async ({ page }) => {
  await page.goto(url("/bcc/e2e-bgc-landing"));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Build your first project");
  await expect(page.locator("[data-bcc-landing], [data-events-skin='bcc'], .bcc-hdr, .bcc-ftr, .bcc-lp-hero")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveCSS("text-transform", "uppercase");
});
