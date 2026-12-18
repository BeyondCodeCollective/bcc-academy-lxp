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

test("the Library card jumps to the first part, then to the next unwatched part", async ({ page, context }) => {
  await signIn(context, "student");
  await page.goto(`${OPEN}/library`);
  const card = page.getByRole("link", { name: "E2E series", exact: true });
  await expect(card).toHaveAttribute("href", "/library/e2e-series/aaaaaaaaaaa");
  await page.goto(`${OPEN}/library/e2e-series/aaaaaaaaaaa`);
  await page.getByRole("button", { name: "Mark as watched" }).click();
  await expect(page.getByRole("button", { name: /watched/i }).first()).toBeVisible();
  await page.goto(`${OPEN}/library`);
  await expect(page.getByRole("link", { name: "E2E series", exact: true })).toHaveAttribute("href", "/library/e2e-series/bbbbbbbbbbb");
  await expect(page.getByText("Continue", { exact: true }).first()).toBeVisible();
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
  const start = page.locator("[data-code-along-hero]").getByRole("link", { name: "Start part 1" });
  await expect(start).toHaveAttribute("href", "/library/code-along-test/episode-one");
  await expect(page.locator("[data-part-state]")).toHaveCount(2);
  await expect(page.locator("[data-part-state='next']")).toHaveCount(1);

  await page.goto(`${OPEN}/library/code-along-test/episode-one`);
  await page.getByRole("button", { name: "Mark as watched" }).click();
  await expect(page.getByRole("button", { name: /watched/i }).first()).toBeVisible();

  await page.goto(`${OPEN}/library/code-along-test`);
  await expect(page.getByText("1 of 2 watched")).toBeVisible();
  const cont = page.locator("[data-code-along-hero]").getByRole("link", { name: "Continue with part 2" });
  await expect(cont).toHaveAttribute("href", "/library/code-along-test/episode-two");
  await expect(page.locator("[data-part-state]").first()).toHaveAttribute("data-part-state", "watched");
});

test("signed in, the series page has no breadcrumb and an episode has one back link to its series", async ({ page, context }) => {
  await signIn(context, "admin");
  await page.goto(`${OPEN}/library/code-along-test`);
  await expect(page.locator("[data-code-along-hero]")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);

  await page.goto(`${OPEN}/library/code-along-test/episode-one`);
  const trail = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(trail.getByRole("link")).toHaveCount(1);
  await expect(trail.getByRole("link")).toHaveAttribute("href", "/library/code-along-test");
  await expect(trail.getByRole("link", { name: "Library" })).toHaveCount(0);
});
