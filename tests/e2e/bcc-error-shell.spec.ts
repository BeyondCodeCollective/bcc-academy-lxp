import { test as base, expect, type BrowserContext } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

// Error pages on a BCC host must stay inside the BCC learner shell (compact app header, cobalt,
// no LXP sidebar). The stub's /__break answers one table with a wrong-shaped body so the page
// throws while rendering, which is how a real outage reaches the error boundary.
const HOST = "learn.wearebcc.org";
const URL_BASE = `http://${HOST}:${process.env.E2E_LAUNCHED_PORT || 3101}`;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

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
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "host mapping is checked once, on desktop"));
test.beforeEach(async ({ request }) => { await request.get(`${STUB}/__reset`); });

async function signIn(context: BrowserContext) {
  const u = USERS.find((x: { key: string }) => x.key === "student");
  const c = sessionCookie(u);
  await context.addCookies([{ name: c.name, value: c.value, url: URL_BASE }]);
}

// Both pages sit under a boundary of their own: the dashboard one renders inside the layout, the
// Library one renders its own BCC header because the Library has no layout chrome.
for (const [path, table, header] of [
  ["/dashboard/settings", "write:students", ".bcc-app-hdr"],
  ["/library/e2e-series/part-1", "library_videos", ".bcc-hdr"],
] as const) {
  test(`${path} error page wears the BCC shell, with no LXP sidebar`, async ({ context, page, request }) => {
    await signIn(context);
    await request.get(`${STUB}/__break?table=${table}`);
    await page.goto(`${URL_BASE}${path}`);
    await expect(page.getByRole("heading", { name: "We hit a snag" })).toBeVisible();
    await expect(page.locator(`[data-events-skin="bcc"] ${header}`).first()).toBeVisible();
    await expect(page.locator(".js-sidebar")).toBeHidden();
    // BCC cobalt on the primary button, and the BGC brand never shows beside it.
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCSS("background-color", "rgb(0, 72, 255)");
    expect(await page.locator("body").innerText()).not.toMatch(/Black Girls Code|BGC/);
  });
}

test("a host that is not BCC keeps the current error page and shell", async ({ context, page, request }) => {
  const u = USERS.find((x: { key: string }) => x.key === "student");
  const c = sessionCookie(u);
  const plain = `http://localhost:${process.env.E2E_LAUNCHED_PORT || 3101}`;
  await context.addCookies([{ name: c.name, value: c.value, url: plain }]);
  await request.get(`${STUB}/__break?table=write:students`);
  await page.goto(`${plain}/dashboard/settings`);
  await expect(page.getByRole("heading", { name: "We hit a snag" })).toBeVisible();
  await expect(page.locator("[data-events-skin='bcc']")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).not.toHaveCSS("background-color", "rgb(0, 72, 255)");
});
