import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The analytics learner list must never select demographics for the browser.
// Export-only columns load through getLearnerExportExtras on click.
describe("analytics learner select", () => {
  const src = readFileSync(join(__dirname, "actions-analytics.ts"), "utf8");
  it("does not select zip, state or date_of_birth", () => {
    const m = src.match(/const STUDENT_FIELDS = "([^"]*)"/);
    expect(m?.[1]).toBeTruthy();
    expect(m![1]).not.toMatch(/\b(zip|state|date_of_birth)\b/);
    expect(src).not.toMatch(/dateOfBirth|ageFromDob/);
  });
});
