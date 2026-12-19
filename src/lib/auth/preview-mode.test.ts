import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import { isCancelledCourseName } from "./preview-mode";

describe("isCancelledCourseName", () => {
  it("flags the CANCELLED prefix in any case", () => {
    expect(isCancelledCourseName("CANCELLED: Field Ready Lab")).toBe(true);
    expect(isCancelledCourseName("  Canceled - Bootcamp")).toBe(true);
  });
  it("keeps normal names", () => {
    expect(isCancelledCourseName("Catalyst Labs")).toBe(false);
    expect(isCancelledCourseName(null)).toBe(false);
  });
});
