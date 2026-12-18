import { test as base, expect } from "@playwright/test";

// Public Code Along submission page. The learn host is mapped to the local server, the Supabase stub
// plays the database, nothing leaves the machine. No email is sent by this feature.
const BCC = "learn.wearebcc.org";
const BGC = "learn.wearebgc.org";
const PORT = process.env.E2E_PORT || 3100;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(
      (url) => ![BCC, BGC, "localhost", "127.0.0.1"].includes(url.hostname) && url.protocol.startsWith("http"),
      (route) => route.abort("blockedbyclient"),
    );
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Playwright fixture use(), not a React hook
    await use(context);
  },
});
test.use({ launchOptions: { args: [`--host-resolver-rules=MAP ${BCC} 127.0.0.1, MAP ${BGC} 127.0.0.1`] } });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "host mapping is checked once, on desktop"));
test.beforeEach(async ({ request }) => { await request.get(`${STUB}/__reset`); });

test("a signed-out visitor submits a GitHub link and sees the success state", async ({ page, request }) => {
  await page.goto(`http://${BCC}:${PORT}/code-along/submit`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Built your playlist app");

  // Empty submit: errors show and nothing is sent.
  await page.getByRole("button", { name: /Submit my app/ }).click();
  await expect(page.getByText("Pick at least one way to show your app.")).toBeVisible();

  await page.getByLabel("Your name").fill("Jordan Reyes");
  await page.getByLabel("Email", { exact: true }).fill("jordan@example.test");
  await page.getByLabel("App name", { exact: true }).fill("Late Night Loops");
  await page.getByLabel("Link to my code").check();
  await page.getByLabel("GitHub link").fill("https://gitlab.com/x/y");
  await page.getByLabel("What’s your playlist about?").fill("Songs for coding at night.");
  await page.getByLabel("Episode you got to").selectOption("Episode 3");
  await page.getByLabel(/What did you add that wasn’t in the episodes\?/).fill("A sleep timer.");
  await page.getByLabel("Zip code").fill("3030");
  await page.getByRole("button", { name: /Submit my app/ }).click();
  await expect(page.getByText(/starts with https:\/\/github.com/)).toBeVisible();
  await expect(page.getByText("Enter a 5-digit US zip code.")).toBeVisible();
  await expect(page.getByText("Tick this box to continue.")).toBeVisible();
  await page.getByLabel("Zip code").fill("30303");
  await page.getByLabel(/I have permission from my parent or guardian/).check();

  await page.getByLabel("GitHub link").fill("https://github.com/jordanr/late-night-loops");
  await page.getByRole("button", { name: /Submit my app/ }).click();
  await expect(page.getByTestId("ca-done")).toContainText("App received");

  const log = (await (await request.get(`${STUB}/__log`)).json()) as string[];
  const write = log.find((l) => l.startsWith("WRITE POST code_along_submissions"));
  expect(write).toContain("late-night-loops");
  expect(write).toContain('"zip_code":"30303"');
  expect(write).toContain("guardian_permission_at");
  expect(write).toContain('"brand":"bcc"');
});

test("the honeypot stores nothing", async ({ page, request }) => {
  await page.goto(`http://${BCC}:${PORT}/code-along/submit`);
  await page.getByLabel("Your name").fill("Bot");
  await page.getByLabel("Email", { exact: true }).fill("bot@example.test");
  await page.getByLabel("App name", { exact: true }).fill("x");
  await page.getByLabel("Link to my code").check();
  await page.getByLabel("GitHub link").fill("https://github.com/a/b");
  await page.getByLabel("What’s your playlist about?").fill("x");
  await page.getByLabel("Episode you got to").selectOption("Episode 1");
  await page.getByLabel("What did you add that wasn’t in the episodes?").fill("x");
  await page.getByLabel("Website").fill("http://spam.example", { force: true });
  await page.getByRole("button", { name: /Submit my app/ }).click();
  await expect(page.getByTestId("ca-done")).toBeVisible();
  const log = (await (await request.get(`${STUB}/__log`)).json()) as string[];
  expect(log.some((l) => l.includes("WRITE POST code_along_submissions"))).toBe(false);
});

test("the BGC host does not serve the page", async ({ page }) => {
  await page.goto(`http://${BGC}:${PORT}/code-along/submit`);
  await expect(page.getByRole("heading", { name: /Built your playlist app/ })).toHaveCount(0);
});
