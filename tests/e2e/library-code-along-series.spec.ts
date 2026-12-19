import { test as base, expect, type BrowserContext } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

// The Library "next unwatched episode" links and the series redirect. Same setup as
// library-session.spec.ts: learn host mapped to the local server, Supabase stub as the database.
// Admin sign-in is used for the Code Along test series; the hidden-test series must 404 for everyone.
const HOST = "learn.wearebcc.org";
const OPEN = `http://${HOST}:${process.env.E2E_LAUNCHED_PORT || 3101}`;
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

async function signIn(context: BrowserContext, key: "student" | "admin") {
  const u = USERS.find((x: { key: string }) => x.key === key)!;
  const c = sessionCookie(u);
  await context.addCookies([{ name: c.name, value: c.value, url: OPEN }]);
}

test("the Library card links to the next episode, and the series URL redirects there", async ({ page, context }) => {
  await signIn(context, "student");
  await page.goto(`${OPEN}/library`);
  await expect(page.getByRole("link", { name: "E2E series", exact: true })).toHaveAttribute("href", "/library/e2e-series/part-1");
  await page.goto(`${OPEN}/library/e2e-series/part-1`);
  await page.getByRole("button", { name: "Mark as watched" }).click();
  await expect(page.getByRole("button", { name: /watched/i }).first()).toBeVisible();
  await page.goto(`${OPEN}/library`);
  await expect(page.getByRole("link", { name: "E2E series", exact: true })).toHaveAttribute("href", "/library/e2e-series/part-2");
  await page.goto(`${OPEN}/library/e2e-series`);
  await expect(page).toHaveURL(/\/library\/e2e-series\/part-2$/);
  await expect(page.locator("[data-playlist]")).toContainText("1 of 2 watched");
});

test("a hidden series is gone for everyone, admins included", async ({ page, context }) => {
  await signIn(context, "admin");
  await page.goto(`${OPEN}/library`);
  await expect(page.getByRole("link", { name: "E2E series", exact: true })).toBeVisible();
  await expect(page.getByText("Hidden test series")).toHaveCount(0);
  // loading.tsx streams first, so check what renders rather than the status.
  for (const path of ["/library/hidden-test", "/library/hidden-test/part-1"]) {
    await page.goto(`${OPEN}${path}`);
    await expect(page.getByRole("heading", { name: "Hidden episode" })).toHaveCount(0);
    await expect(page.locator("[data-playlist]")).toHaveCount(0);
  }
});

test("Code Along: the series URL opens episode 1, the playlist ticks it off and continues at episode 2", async ({ page, context }) => {
  await signIn(context, "admin");
  await page.goto(`${OPEN}/library/code-along-test`);
  await expect(page).toHaveURL(/\/library\/code-along-test\/part-1$/);
  await expect(page.locator("[data-playlist]")).toContainText("0 of 2 watched");
  await page.getByRole("button", { name: "Mark as watched" }).click();
  await expect(page.getByRole("button", { name: /watched/i }).first()).toBeVisible();
  await page.goto(`${OPEN}/library/code-along-test`);
  await expect(page).toHaveURL(/\/library\/code-along-test\/part-2$/);
  await expect(page.locator("[data-playlist]")).toContainText("1 of 2 watched");
});

for (const signedIn of [true, false]) {
  test(`${signedIn ? "signed in" : "signed out"}: episode page back link and playlist`, async ({ page, context }) => {
    // The hidden test series only shows to an admin; the e2e series is public once launched.
    if (signedIn) await signIn(context, "admin");
    const slug = signedIn ? "code-along-test" : "e2e-series";
    await page.goto(`${OPEN}/library/${slug}/part-1`);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
    await expect(page.locator("[data-library-back]")).toHaveAttribute("href", "https://www.wearebcc.org/en/learn");
    await expect(page.locator("[data-episode-bar]")).toContainText(/Episode 1 of \d+/);
    await expect(page.locator("[data-playlist] [aria-current=page]")).toBeVisible();
  });
}

test("old video-id URLs permanently redirect to part-N, and bad parts 404", async ({ page, request }) => {
  // The API request context ignores the browser's host mapping, so hit the port and send the Host header.
  const raw = `http://127.0.0.1:${process.env.E2E_LAUNCHED_PORT || 3101}`;
  const get = (path: string) => request.get(`${raw}${path}`, { maxRedirects: 0, headers: { host: HOST } });
  const old = await get("/library/e2e-series/bbbbbbbbbbb");
  expect(old.status()).toBe(308);
  expect(old.headers()["location"]).toContain("/library/e2e-series/part-2");
  // part-0 and unknown slugs go through the redirect handler (a real 404); a part past the end is
  // the page's own notFound, which streams behind the loading skeleton, so check what renders.
  expect((await get("/library/e2e-series/part-0")).status()).toBe(404);
  await page.goto(`${OPEN}/library/e2e-series/part-99`);
  await expect(page.locator("[data-library-title]")).toHaveCount(0);
  expect((await get("/library/e2e-series/nope")).status()).toBe(404);
  await page.goto(`${OPEN}/library/e2e-series/bbbbbbbbbbb`);
  await expect(page).toHaveURL(/\/library\/e2e-series\/part-2$/);
});

test("Previous, Next and the playlist all use part-N links", async ({ page }) => {
  await page.goto(`${OPEN}/library/e2e-series/part-1`);
  await expect(page.getByRole("link", { name: /Next/ })).toHaveAttribute("href", "/library/e2e-series/part-2");
  await page.goto(`${OPEN}/library/e2e-series/part-2`);
  await expect(page.getByRole("link", { name: /Previous/ })).toHaveAttribute("href", "/library/e2e-series/part-1");
  for (const href of await page.locator("aside a[href^='/library/e2e-series/']").evaluateAll((els) => els.map((e) => e.getAttribute("href")))) {
    expect(href).toMatch(/\/part-\d+$/);
  }
});
