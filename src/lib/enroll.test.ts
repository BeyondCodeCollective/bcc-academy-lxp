import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase, type Call } from "@/test-utils/supabase-mock";

const db = vi.hoisted(() => ({
  // What the database hands back: a wildcard pattern also matches other addresses.
  invites: [] as { token: string; email: string }[],
  calls: [] as Call[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/programs/server", () => ({ resolveHomeProgramSlug: async () => "catalyst" }));
vi.mock("@/lib/invite-token", () => ({ generateInviteToken: () => "fresh" }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () =>
    makeSupabase((table) => (table === "invites" ? { data: db.invites } : { data: null }), db.calls),
}));

import { enrollEmailInTrack } from "./enroll";

beforeEach(() => {
  db.invites = [{ token: "victim", email: "john@example.test" }];
  db.calls.length = 0;
});

describe("enrollEmailInTrack invite reuse", () => {
  it.each(["j_hn@example.test", "j%@example.test", "j*@example.test"])(
    "never hands %s another address's token",
    async (email) => {
      expect(await enrollEmailInTrack(email, "course")).toMatchObject({ inviteToken: "fresh", isNew: true });
    },
  );

  it("reuses the address's own token whatever its case", async () => {
    db.invites = [{ token: "mine", email: "John@Example.test" }];
    expect(await enrollEmailInTrack("john@example.test", "course")).toMatchObject({ inviteToken: "mine", isNew: false });
  });
});
