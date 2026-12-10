import { describe, expect, it, vi } from "vitest";

// "Select all matching" reads the roster on behalf of the browser, so it must
// stay behind the same gate as every admin mutation, including the
// "Preview as student" restriction that requireCapability enforces.
const gate = vi.hoisted(() => ({ touched: false }));

vi.mock("./actions-shared", () => ({
  requireManager: async () => {
    throw new Error("Exit student preview to make changes.");
  },
  requireAdmin: async () => {
    throw new Error("Not authorized");
  },
  resolveProgramForActor: async () => {
    gate.touched = true;
    return "p";
  },
  assertTrackInActorProgram: async () => {},
  logAdminAccess: () => {},
}));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => {
    gate.touched = true;
    return {};
  },
  createClient: () => {
    gate.touched = true;
    return {};
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { matchingLearnerIds } from "./actions-tracks";

describe("matchingLearnerIds", () => {
  it("rejects while previewing as a student and reads nothing", async () => {
    await expect(matchingLearnerIds("catalyst", { q: "", track: "all" })).rejects.toThrow(/preview/i);
    expect(gate.touched).toBe(false);
  });
});
