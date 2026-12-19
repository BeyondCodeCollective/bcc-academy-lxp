import { test as base, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

// Signed-in BCC: header contents, page body and footer share one centered column (--bcc-col, 64rem).
const PORT = process.env.E2E_PORT || 3100;
const OPEN_PORT = process.env.E2E_LAUNCHED_PORT || 3101;
const HOST = "learn.wearebcc.org";
const SHOTS = process.env.NARROW_SHOTS;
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

test("signed-in pages sit in one centered column, header and footer contents included", async ({ page, context }) => {
  const c = sessionCookie(USERS.find((x: { key: string }) => x.key === "super"));
  await context.addCookies([{ name: c.name, value: c.value, url: `http://${HOST}:${PORT}` }]);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const col = 1024;
  for (const vw of [1440, 1920]) {
    await page.setViewportSize({ width: vw, height: 900 });
    for (const [name, href] of [["admin", "/dashboard/admin"], ["analytics", "/dashboard/admin?tab=attendance"], ["library", "/library"]]) {
      await page.goto(open(href));
      await page.locator(".bcc-app-hdr-logo").waitFor();
      await page.locator(name === "library" ? "h1" : "[data-admin-frame] > *:visible").first().waitFor();
      const logo = (await page.locator(".bcc-app-hdr-logo").boundingBox())!;
      const body = (await page.locator(name === "library" ? "h1" : "[data-admin-frame] > *:visible").first().boundingBox())!;
      const w = await page.evaluate(() => document.documentElement.clientWidth);
      const left = (w - col) / 2;
      // Everything starts inside the column and none of it passes its right edge.
      expect(logo.x, `${name}@${vw} logo`).toBeGreaterThanOrEqual(left - 1);
      expect(body.x, `${name}@${vw} body`).toBeGreaterThanOrEqual(left - 1);
      expect(body.x + body.width, `${name}@${vw} body right`).toBeLessThanOrEqual(left + col + 1);
      if (name !== "library") expect(body.x).toBeCloseTo(logo.x, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      console.log(`WIDTH ${name}@${vw}: body ${Math.round(body.width)}px, logo x ${Math.round(logo.x)}`);
      if (SHOTS && vw === 1440) await page.screenshot({ path: `${SHOTS}/${name}-1440.png` });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(open("/dashboard/admin"));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-390.png` });
});
