import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeSupabase } from "@/test-utils/supabase-mock";

const db = vi.hoisted(() => ({ email: "" }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/programs/brand", () => ({ orgForProgram: async () => "bcc" }));
vi.mock("@/lib/programs/server", () => ({
  resolveHomeProgramSlug: async () => "catalyst",
  getProgramWithOverrides: async () => ({ name: "Catalyst" }),
}));
vi.mock("@/lib/invite-token", () => ({ generateInviteToken: () => "fresh" }));
vi.mock("@/lib/eventbrite", () => ({
  fetchEventbriteOrder: async () => ({ orderId: "o1", eventId: "e1", email: db.email, name: "" }),
}));
vi.mock("@/lib/landing-pages", () => ({ getLandingByEventbriteId: async () => ({ slug: "camp", trackSlug: "course" }) }));
vi.mock("@/lib/email", () => ({ sendEventConfirmationEmail: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  // The database hands back another address's invite, as a wildcard pattern would.
  createServiceClient: () =>
    makeSupabase((table) =>
      table === "invites" ? { data: [{ token: "victim", email: "john@example.test" }] } : { data: null },
    ),
}));

import { processEventbriteOrder } from "./eventbrite-funnel";

beforeEach(() => {
  db.email = "";
});

describe("processEventbriteOrder invite reuse", () => {
  it.each(["j_hn@example.test", "j%@example.test", "j*@example.test"])(
    "never hands %s another address's token",
    async (email) => {
      db.email = email;
      expect(await processEventbriteOrder("o1", "https://bccacademy.io")).toMatchObject({ inviteToken: "fresh" });
    },
  );

  it("reuses the buyer's own token", async () => {
    db.email = "John@Example.test";
    expect(await processEventbriteOrder("o1", "https://bccacademy.io")).toMatchObject({ inviteToken: "victim" });
  });
});
