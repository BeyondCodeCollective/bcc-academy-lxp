import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The admin page must never select demographics for the browser. Export-only
// columns load through loadAttendanceExportExtras on click.
describe("admin page roster select", () => {
  const src = readFileSync(join(__dirname, "page.tsx"), "utf8");
  it("does not select zip, state or date_of_birth", () => {
    for (const m of src.matchAll(/\.select\(([^)]*)\)/g)) {
      expect(m[1]).not.toMatch(/\b(zip|date_of_birth)\b/);
    }
    expect(src).not.toMatch(/rosterColumns\s*=[^;]*\b(zip|date_of_birth)\b/);
  });
});
