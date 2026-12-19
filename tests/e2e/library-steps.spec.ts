import { test as base, expect, type BrowserContext } from "@playwright/test";
import { USERS, sessionCookie, CA_STEP_IDS } from "./support/fixtures.mjs";

// Code Along steps on a Library video page. Same setup as library-session.spec.ts: the learn host
// is mapped to the local server, the Supabase stub plays the database, nothing leaves the machine.
// The test series is hidden, so a learner never sees it even after launch; only an admin does.
const HOST = "learn.wearebcc.org";
const OPEN = `http://${HOST}:${process.env.E2E_LAUNCHED_PORT || 3101}`;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;
const PAGE = `${OPEN}/library/code-along-test/part-1`;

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
  return u as { id: string };
}
const saved = async (request: { get(u: string): Promise<{ json(): Promise<unknown> }> }) =>
  (await (await request.get(`${STUB}/__steps`)).json()) as { step_id: string; checked: number[]; done: boolean }[];

test("a hidden series is not shown to a learner, even after launch", async ({ page, context }) => {
  await signIn(context, "student");
  // loading.tsx streams first, so the status may already be 200: check the page is the not-found one.
  await page.goto(PAGE);
  await expect(page.getByRole("heading", { name: "Code Along episode one" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Steps" })).toHaveCount(0);
  await page.goto(`${OPEN}/library`);
  await expect(page.getByText("Code Along test series")).toHaveCount(0);
});

test("ticking the checklist unlocks Next step and lands on the next step", async ({ page, context, request }) => {
  await signIn(context, "admin");
  await page.setViewportSize({ width: 700, height: 820 });
  expect((await page.goto(PAGE))?.status()).toBe(200);

  const next = page.getByRole("button", { name: "Next step" });
  await expect(page.getByRole("heading", { name: "Create the project", level: 3 })).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(page.getByRole("link", { name: "Catch me up" })).toHaveAttribute("href", "https://example.test/code-along/step-1.zip");

  // Beside Xcode (about 700px): the first checkbox is on screen without scrolling past the video.
  const box = await page.getByText("Project is named MusicApp").boundingBox();
  expect(box && box.y + box.height).toBeLessThan(820);
  await page.screenshot({ path: "test-results/code-along/700-step-1.png" });

  await page.getByText("Xcode is open").click();
  await expect(next).toBeDisabled();
  await page.getByText("Project is named MusicApp").click();
  await expect(next).toBeEnabled();
  await expect.poll(async () => (await saved(request)).find((r) => r.step_id === CA_STEP_IDS[0])?.checked).toEqual([0, 1]);

  await next.click();
  await expect(page.getByRole("heading", { name: "Add a song row", level: 3 })).toBeVisible();
  await expect(page.getByTestId("steps-done")).toHaveText("1");
  await expect(page.getByRole("button", { name: "Next step" })).toBeDisabled();
  expect((await saved(request)).find((r) => r.step_id === CA_STEP_IDS[0])).toMatchObject({ done: true });
  await page.screenshot({ path: "test-results/code-along/700-step-2.png" });
});

test("a returning learner reopens on the first step not done, with their ticks", async ({ page, context }) => {
  await signIn(context, "admin");
  await page.goto(PAGE);
  await page.getByText("Xcode is open").click();
  await page.getByText("Project is named MusicApp").click();
  await page.getByRole("button", { name: "Next step" }).click();
  await page.getByText("SongRow compiles").click();
  await expect(page.getByText("SongRow compiles")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Add a song row", level: 3 })).toBeVisible();
  await expect(page.getByLabel("SongRow compiles")).toBeChecked();
});

test("the last step finishes the video and the chapter list jumps back to any step", async ({ page, context, request }) => {
  await signIn(context, "admin");
  await page.goto(PAGE);
  await page.getByText("Xcode is open").click();
  await page.getByText("Project is named MusicApp").click();
  await page.getByRole("button", { name: "Next step" }).click();
  await page.getByText("SongRow compiles").click();
  await page.getByText("Preview shows a row").click();
  await page.getByRole("button", { name: "Next step" }).click();
  await page.getByText("The list scrolls").click();
  await page.getByRole("button", { name: "Finish and watch the next video" }).click();
  await expect(page).toHaveURL(/\/library\/code-along-test\/part-2$/);
  expect((await saved(request)).filter((r) => r.done)).toHaveLength(3);

  await page.goto(PAGE);
  await page.getByRole("list", { name: "All steps" }).getByRole("button", { name: /Create the project/ }).click();
  await expect(page.getByRole("heading", { name: "Create the project", level: 3 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next step" })).toBeEnabled();
});

test("moving from a long episode to a one-step episode with no checklist does not crash", async ({ page, context }) => {
  await signIn(context, "admin");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(PAGE);
  // Walk to the last step of episode one, then follow the Next link in client navigation.
  await page.getByRole("list", { name: "All steps" }).getByRole("button", { name: /Show the list/ }).click();
  await expect(page.getByRole("heading", { name: "Show the list", level: 3 })).toBeVisible();
  await page.getByRole("link", { name: /^Next/ }).click();
  await expect(page).toHaveURL(/part-2$/);
  await expect(page.getByRole("heading", { name: "Watch", level: 3 })).toBeVisible();
  await expect(page.getByTestId("steps-done")).toHaveText("0");
  // No checklist means nothing to tick: Next is open straight away.
  await expect(page.getByRole("button", { name: "Back to the series" }).or(page.getByRole("button", { name: /Finish and back to the series/ }))).toBeEnabled();
  expect(errors).toEqual([]);
});

test("desktop layout puts the steps beside the video", async ({ page, context }) => {
  await signIn(context, "admin");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  // Wait for the real page first: the loading skeleton also has an .aspect-video box.
  await page.getByRole("region", { name: "Steps" }).waitFor();
  const video = await page.locator(".aspect-video").first().boundingBox();
  const panel = await page.getByRole("region", { name: "Steps" }).boundingBox();
  expect(video, "video box").not.toBeNull();
  expect(panel, "panel box").not.toBeNull();
  expect(panel!.x).toBeGreaterThan(video!.x + video!.width - 1);
  await page.screenshot({ path: "test-results/code-along/desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/code-along/phone.png" });
});
