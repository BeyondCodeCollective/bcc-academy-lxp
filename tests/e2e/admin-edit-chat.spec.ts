import { test, expect } from "./support/test";
import { loginAs } from "./support/helpers";

// The "Ask Claude" panel is master-only admin chrome. Closing it must never reach the error page,
// even when a browser extension wraps scrollIntoView and hands back a Promise (React would call
// that as the effect cleanup on close and throw "is not a function"). The test server treats
// admin@example.test as a master (MASTER_EMAILS in playwright.local.config.ts).
test("closing Ask Claude keeps the admin page, with a scrollIntoView that returns a Promise", async ({ page, context }) => {
  await context.addInitScript(() => {
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, ...a: Parameters<typeof orig>) {
      orig.apply(this, a);
      return Promise.resolve() as unknown as void;
    };
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await loginAs(context, "admin", { program: "atg" });
  await page.goto("/dashboard/admin");
  const toggle = page.getByRole("button", { name: "Ask Claude", exact: true });
  await toggle.click();
  const panel = page.getByRole("region", { name: "Ask Claude to edit this course" });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByText("We hit a snag")).toHaveCount(0);
  expect(errors).toEqual([]);
});
