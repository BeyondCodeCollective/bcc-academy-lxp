import { test, expect } from "./support/test";
import { loginAs } from "./support/helpers";

// Which surveys need an account. Enrolled learners answer at /dashboard/survey/<id>
// (saved against their account, never re-asking name or email). The public
// /survey/<id> route is only for people with no account.
// Submitting is covered by unit tests (src/app/dashboard/survey-save.test.ts): the
// local Supabase stub does not scope rows per caller, so it cannot test a save.

test.describe("public survey route", () => {
  test("a visitor with no account can open a public survey", async ({ page }) => {
    const res = await page.goto("/survey/bcc-learner-intake");
    expect(res?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe("/survey/bcc-learner-intake");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  });

  test("an unknown public survey is a 404, not a crash", async ({ page }) => {
    const res = await page.goto("/survey/not-a-survey");
    expect(res?.status()).toBe(404);
  });

  for (const id of ["security-plus-midpoint", "security-plus-post", "mass-fall-2026-post"]) {
    test(`learner survey ${id} sends a logged-out visitor to log in, then back`, async ({ page }) => {
      await page.goto(`/survey/${id}`);
      const u = new URL(page.url());
      expect(u.pathname).toBe("/login");
      expect(u.searchParams.get("next")).toBe(`/dashboard/survey/${id}`);
    });
  }
});

test.describe("signed-in survey route", () => {
  test("a logged-out visitor is walled off", async ({ page }) => {
    await page.goto("/dashboard/survey/bcc-learner-intake");
    expect(new URL(page.url()).pathname).toBe("/login");
  });

  test("an enrolled learner can open the intake survey in the dashboard", async ({ page, context }) => {
    await loginAs(context, "student");
    const res = await page.goto("/dashboard/survey/bcc-learner-intake");
    expect(res?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe("/dashboard/survey/bcc-learner-intake");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  });
});
