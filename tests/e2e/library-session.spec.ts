import { test as base, expect, type BrowserContext } from "@playwright/test";
import { USERS, sessionCookie, LIB_VIDEO_IDS } from "./support/fixtures.mjs";

// The Library is served from learn.wearebcc.org. These tests drive a real browser at that
// hostname (mapped to the local server) so cookies are scoped to the real learn host, not
// localhost: the signed-in session must be recognised on /library, and a learner's progress must
// save. Port 3100 runs with the launch gate closed (admins only), 3101 with LIBRARY_LAUNCHED=true.
const HOST = "learn.wearebcc.org";
const CLOSED = `http://${HOST}:${process.env.E2E_PORT || 3100}`;
const OPEN = `http://${HOST}:${process.env.E2E_LAUNCHED_PORT || 3101}`;
const STUB = `http://localhost:${process.env.E2E_STUB_PORT || 54399}`;

const test = base.extend({
  context: async ({ context }, use) => {
    // Nothing leaves the machine: only the mapped learn host and the local stub are reachable.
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

type Key = "student" | "admin";
async function signIn(context: BrowserContext, key: Key, base: string, opts: { expired?: boolean } = {}) {
  const u = USERS.find((x: { key: string }) => x.key === key);
  const c = sessionCookie(u, { expired: opts.expired });
  await context.addCookies([{ name: c.name, value: c.value, url: base }]);
  return u as { id: string; key: string };
}
const stubLog = async (request: { get(u: string): Promise<{ json(): Promise<string[]> }> }) => (await (await request.get(`${STUB}/__log`)).json()) as string[];

test("enrolled learner on the BCC learn host is sent to their course, not back to /dashboard", async ({ request }) => {
  const u = USERS.find((x: { key: string }) => x.key === "student");
  const c = sessionCookie(u);
  // x-forwarded-host fakes the learn host (brandForHeaders reads it first); the redirect's origin is localhost under next start, so only the path is checked.
  const res = await request.get(`${CLOSED.replace(HOST, "localhost")}/dashboard/switch-program?track=mass`, {
    maxRedirects: 0,
    headers: { "x-forwarded-host": HOST, cookie: `${c.name}=${c.value}` },
  });
  expect(res.status()).toBe(307);
  expect(new URL(res.headers()["location"]).pathname).toBe("/dashboard/track/mass");
});

test("certificate on the BCC host is cobalt and verifies against that host", async ({ request }) => {
  const res = await request.get("/certificate/00000000-0000-4000-8000-000000000999", { headers: { "x-forwarded-host": HOST } });
  expect(res.status()).toBe(200);
  const html = (await res.text()).replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!-- -->/g, "");
  expect(html).toContain('data-events-skin="bcc"');
  expect(html).toContain("background-color:#0048ff");
  expect(html).toContain(`Verify at ${HOST}/certificate/`);
  expect(html).not.toContain("bccacademy.io");
});

test("signed-out visitor is refused while the gate is closed", async ({ page }) => {
  expect((await page.goto(`${CLOSED}/library`))?.status()).toBe(404);
});

test("a student is refused while the gate is closed", async ({ page, context }) => {
  await signIn(context, "student", CLOSED);
  expect((await page.goto(`${CLOSED}/library`))?.status()).toBe(404);
});

test("an admin signed in on the learn host is recognised on /library and its series pages", async ({ page, context }) => {
  await signIn(context, "admin", CLOSED);
  expect((await page.goto(`${CLOSED}/library`))?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Free video series", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Beyond Code Collective, my courses" }).first()).toBeVisible();
  expect((await page.goto(`${CLOSED}/library/e2e-series/part-1`))?.status()).toBe(200);
  await expect(page.getByRole("button", { name: "Mark as watched" })).toBeVisible();
});

test("an admin whose access token has expired is refreshed once and still recognised", async ({ page, context, request }) => {
  await signIn(context, "admin", CLOSED, { expired: true });
  expect((await page.goto(`${CLOSED}/library`))?.status()).toBe(200);
  await expect(page.getByRole("link", { name: "Beyond Code Collective, my courses" }).first()).toBeVisible();
  expect((await stubLog(request)).filter((l) => l.startsWith("REFRESH"))).toHaveLength(1);
  // The rotated cookie is what the browser now holds, so the next request needs no refresh.
  expect((await page.goto(`${CLOSED}/library/e2e-series/part-1`))?.status()).toBe(200);
  expect((await stubLog(request)).filter((l) => l.startsWith("REFRESH"))).toHaveLength(1);
});

test("after launch a signed-in learner sees themselves signed in and their progress saves", async ({ page, context, request }) => {
  const u = await signIn(context, "student", OPEN);
  expect((await page.goto(`${OPEN}/library/e2e-series/part-1`))?.status()).toBe(200);
  await expect(page.getByRole("link", { name: "Beyond Code Collective, my courses" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Mark as watched" }).click();
  await expect(page.getByRole("button", { name: /Watched\. Undo/ })).toBeVisible();
  const rows = (await (await request.get(`${STUB}/__progress`)).json()) as { student_id: string; video_id: string; watched: boolean }[];
  expect(rows.find((r) => r.video_id === LIB_VIDEO_IDS[0])).toMatchObject({ student_id: u.id, watched: true });
  expect((await stubLog(request)).some((l) => l.startsWith("WRITE POST library_progress as student"))).toBe(true);
});

test("after launch a learner whose token expired still saves progress", async ({ page, context, request }) => {
  const u = await signIn(context, "student", OPEN, { expired: true });
  expect((await page.goto(`${OPEN}/library/e2e-series/part-2`))?.status()).toBe(200);
  await page.getByRole("button", { name: "Mark as watched" }).click();
  await expect(page.getByRole("button", { name: /Watched\. Undo/ })).toBeVisible();
  const rows = (await (await request.get(`${STUB}/__progress`)).json()) as { student_id: string; video_id: string; watched: boolean }[];
  expect(rows.find((r) => r.video_id === LIB_VIDEO_IDS[1])).toMatchObject({ student_id: u.id, watched: true });
  expect((await stubLog(request)).filter((l) => l.startsWith("REFRESH"))).toHaveLength(1);
});

test("after launch a signed-out visitor can watch and is offered sign in only to save progress", async ({ page }) => {
  expect((await page.goto(`${OPEN}/library/e2e-series/part-1`))?.status()).toBe(200);
  await expect(page.locator("iframe, video").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to save your progress" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark as watched" })).toHaveCount(0);
});

test("Library video, sign up, back on the same video, all in the wearebcc.org look", async ({ page, context }) => {
  const video = "/library/e2e-series/part-1";
  await page.goto(`${OPEN}${video}`);
  await page.getByRole("link", { name: "Sign in to save your progress" }).click();

  // The sign-up page carries the same header as the Library, keeps where the visitor came from,
  // and never shows the old BCC Academy name or dark portal look.
  await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(video).replace(/\//g, "%2F")}$`));
  await expect(page.getByRole("heading", { name: "Sign in.", level: 1 })).toBeVisible();
  await expect(page.locator("header.bcc-hdr")).toBeVisible();
  await expect(page).toHaveTitle(/Beyond Code Collective/);
  await expect(page.locator("body")).not.toContainText("BCC Academy");
  await expect(page.locator("[data-events-skin='bcc']")).toBeVisible();

  // /signup is the same page with sign-up wording, and carries next through.
  await page.goto(`${OPEN}/signup?next=${encodeURIComponent(video)}`);
  await expect(page.getByRole("heading", { name: "Create your account.", level: 1 })).toBeVisible();
  await expect(page.locator("header.bcc-hdr")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("BCC Academy");

  // The emailed link lands on /auth/confirm, also in the BCC look.
  await page.goto(`${OPEN}/auth/confirm?token_hash=abc&type=magiclink&next=${encodeURIComponent(video)}`);
  await expect(page.locator("header.bcc-hdr")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("BCC Academy");

  // After the session is set the callback sends the learner to next, which is the video itself.
  await signIn(context, "student", OPEN);
  await page.goto(`${OPEN}${video}`);
  await expect(page).toHaveURL(new RegExp(`${video}$`));
  await expect(page.getByRole("button", { name: "Mark as watched" })).toBeVisible();
});

test("signed-in learner pages on the BCC host use the compact app header, not the marketing header", async ({ request }) => {
  const u = USERS.find((x: { key: string }) => x.key === "student");
  const c = sessionCookie(u);
  // x-forwarded-host fakes the learn host (brandForHeaders reads it first). The header renders server side;
  // scripts are stripped because the flight payload also carries the 404 page tree.
  const res = await request.get(`${CLOSED.replace(HOST, "localhost")}/dashboard/track/mass`, {
    headers: { "x-forwarded-host": HOST, cookie: `${c.name}=${c.value}` },
  });
  const html = (await res.text()).replace(/<script[\s\S]*?<\/script>/g, "");
  expect(html).toContain(`class="bcc-app-hdr`);
  expect(html).not.toContain(`class="bcc-hdr-utility`);
  expect(html).not.toContain("Who’s coding your future?");
});

// Admin pages carry the same shell on the BCC host: compact header with the admin navigation, no left sidebar.
// The BGC host keeps its own sidebar and never picks up the BCC header. Rendered server side, scripts stripped.
async function adminHtml(request: { get(u: string, o: object): Promise<{ text(): Promise<string> }> }, host: string) {
  const u = USERS.find((x: { key: string }) => x.key === "admin");
  const c = sessionCookie(u);
  const res = await request.get(`${CLOSED.replace(HOST, "localhost")}/dashboard/admin`, {
    headers: { "x-forwarded-host": host, cookie: `${c.name}=${c.value}; program-override=atg` },
  });
  return (await res.text()).replace(/<script[\s\S]*?<\/script>/g, "");
}

test("admin pages on the BCC host use the compact app header with admin navigation and no old sidebar", async ({ request }) => {
  const html = await adminHtml(request, HOST);
  expect(html).toContain(`class="bcc-app-hdr`);
  expect(html).toContain("data-bcc-admin");
  // Admin mode: the header itself carries the tabs and Manage, no second row (see bcc-shell-header.spec.ts).
  expect(html).toContain("bcc-admin-hdr");
  expect(html).not.toContain("data-admin-menu");
  expect(html).not.toContain("bcc-admin-bar");
  expect(html).toContain(">Today<");
  expect(html).not.toContain("js-sidebar");
  expect(html).not.toContain(`class="bcc-hdr-utility`);
});

test("admin pages on the BGC host keep their own sidebar and get no BCC header", async ({ request }) => {
  const html = await adminHtml(request, "learn.wearebgc.org");
  expect(html).toContain("js-sidebar");
  expect(html).not.toContain("bcc-app-hdr");
  expect(html).not.toContain("data-bcc-admin");
});
