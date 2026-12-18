import { test as base, expect, type BrowserContext } from "@playwright/test";
import { USERS, sessionCookie } from "./support/fixtures.mjs";

// The Code Along series page and the Library "next unwatched part" links. Same setup as
// library-session.spec.ts: learn host mapped to the local server, Supabase stub as the database.
// The Code Along test series is hidden, so only an admin sees it.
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

test("the Library card always links to the series page, whatever the progress", async ({ page, context }) => {
  await signIn(context, "student");
  await page.goto(`${OPEN}/library`);
  const card = page.getByRole("link", { name: "E2E series", exact: true });
  await expect(card).toHaveAttribute("href", "/library/e2e-series");
  await page.goto(`${OPEN}/library/e2e-series/part-1`);
  await page.getByRole("button", { name: "Mark as watched" }).click();
  await expect(page.getByRole("button", { name: /watched/i }).first()).toBeVisible();
  await page.goto(`${OPEN}/library`);
  await expect(page.getByRole("link", { name: "E2E series", exact: true })).toHaveAttribute("href", "/library/e2e-series");
  await page.goto(`${OPEN}/library/e2e-series`);
  await expect(page.getByRole("link", { name: "Continue Part 2" })).toHaveAttribute("href", "/library/e2e-series/part-2");
});

test("a signed-out visitor is refused the hidden Code Along series page", async ({ page }) => {
  await page.goto(`${OPEN}/library/code-along-test`);
  await expect(page.locator("[data-code-along-hero]")).toHaveCount(0);
  await expect(page.getByText("Code Along test series")).toHaveCount(0);
});

test("the Code Along series page shows 0 of 2 and starts at part 1, then continues at part 2", async ({ page, context }) => {
  await signIn(context, "admin");
  await page.goto(`${OPEN}/library/code-along-test`);
  await expect(page.locator("[data-code-along-hero]")).toBeVisible();
  await expect(page.getByText("0 of 2 watched")).toBeVisible();
  const start = page.locator("[data-code-along-hero]").getByRole("link", { name: "Start Part 1", exact: true });
  await expect(start).toHaveAttribute("href", "/library/code-along-test/part-1");
  await expect(page.locator("[data-part-state]")).toHaveCount(2);
  await expect(page.locator("[data-part-state='next']")).toHaveCount(1);

  await page.goto(`${OPEN}/library/code-along-test/part-1`);
  await page.getByRole("button", { name: "Mark as watched" }).click();
  await expect(page.getByRole("button", { name: /watched/i }).first()).toBeVisible();

  await page.goto(`${OPEN}/library/code-along-test`);
  await expect(page.getByText("1 of 2 watched")).toBeVisible();
  const cont = page.locator("[data-code-along-hero]").getByRole("link", { name: "Continue Part 2", exact: true });
  await expect(cont).toHaveAttribute("href", "/library/code-along-test/part-2");
  await expect(page.locator("[data-part-state]").first()).toHaveAttribute("data-part-state", "watched");
});

for (const signedIn of [true, false]) {
  test(`${signedIn ? "signed in" : "signed out"}: series trail, part page back link`, async ({ page, context }) => {
    // The hidden test series only shows to an admin; the e2e series is public once launched.
    if (signedIn) await signIn(context, "admin");
    const slug = signedIn ? "code-along-test" : "e2e-series";
    const trail = page.getByRole("navigation", { name: "Breadcrumb" });

    await page.goto(`${OPEN}/library/${slug}`);
    await expect(trail.getByRole("link")).toHaveCount(2);
    await expect(trail.getByRole("link").first()).toHaveAttribute("href", "/library");
    await expect(trail.getByRole("link").nth(1)).toHaveAttribute("href", `/library/${slug}`);
    await expect(trail).not.toContainText("Part");
    await expect(trail).not.toContainText("My Courses");

    await page.goto(`${OPEN}/library/${slug}/part-1`);
    // A part page has one way back (a plain link above the title) and an Episode N of M line.
    await expect(trail).toHaveCount(0);
    await expect(page.locator("[data-library-back]")).toHaveAttribute("href", `/library/${slug}`);
    await expect(page.locator("[data-episode-bar]")).toContainText(/Episode 1 of \d+/);
    await page.getByRole("button", { name: "All episodes" }).click();
    await expect(page.locator("#all-episodes [aria-current=page]")).toContainText("Episode 1");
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

test("Previous, Next and the series list all use part-N links", async ({ page }) => {
  await page.goto(`${OPEN}/library/e2e-series/part-1`);
  await expect(page.getByRole("link", { name: /Next/ })).toHaveAttribute("href", "/library/e2e-series/part-2");
  await page.goto(`${OPEN}/library/e2e-series/part-2`);
  await expect(page.getByRole("link", { name: /Previous/ })).toHaveAttribute("href", "/library/e2e-series/part-1");
  for (const href of await page.locator("aside a[href^='/library/e2e-series/']").evaluateAll((els) => els.map((e) => e.getAttribute("href")))) {
    expect(href).toMatch(/\/part-\d+$/);
  }
});
