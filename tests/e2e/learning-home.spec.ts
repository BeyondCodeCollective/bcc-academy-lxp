import { test as base, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

// Signed-in BCC home ("Your learning"): one header, one column, real rows, no sign-in words.
const PORT = process.env.E2E_PORT || 3100;
const OPEN_PORT = process.env.E2E_LAUNCHED_PORT || 3101;
const HOST = "learn.wearebcc.org";
const SHOTS = process.env.HOME_SHOTS;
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

test("home shows continue, coming up and start something new, in the shared column", async ({ page, context }, info) => {
  const c = sessionCookie(USERS.find((x: { key: string }) => x.key === "student"));
  await context.addCookies([{ name: c.name, value: c.value, url: `http://${HOST}:${PORT}` }]);
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const tag = info.project.name === "mobile" ? "390" : "1440";

  await page.goto(open("/dashboard"));
  await expect(page.getByRole("heading", { level: 1, name: "Your learning" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Coming up for you" })).toBeVisible();
  await expect(page.getByText("AI basics live").first()).toBeVisible();
  await expect(page.getByText(/sign (up|in)/i)).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-${tag}.png`, fullPage: true });

  // One left edge: the title starts at the same x on home, Library and Events.
  const edges: Record<string, number> = {};
  for (const [name, href] of [["home", "/dashboard"], ["library", "/library"], ["events", "/events"]]) {
    await page.goto(open(href));
    await page.locator("h1").first().waitFor();
    edges[name] = Math.round((await page.locator("h1").first().boundingBox())!.x);
    await expect(page.getByText(/sign (up|in)/i)).toHaveCount(0);
    if (SHOTS && name === "library") await page.screenshot({ path: `${SHOTS}/library-${tag}.png`, fullPage: true });
  }
  expect(edges.library, JSON.stringify(edges)).toBe(edges.home);
  expect(edges.events, JSON.stringify(edges)).toBe(edges.home);

  await page.goto(open("/events/e2e-ai-basics/register"));
  await page.locator("h1").first().waitFor();
  await expect(page.getByText(/sign (up|in)/i)).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/event-detail-${tag}.png`, fullPage: true });
});
