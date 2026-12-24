import { describe, expect, it, vi } from "vitest";
import { makeSupabase } from "@/test-utils/supabase-mock";

vi.mock("@/lib/rate-limit-action", () => ({ publicActionLimit: async () => null }));
vi.mock("@/lib/event-checkin", () => ({ verifyEventCheckinKey: () => true, checkinWindowState: () => "open" }));
vi.mock("@/lib/supabase/server", () => ({
  // The database hands back another address's registration, as a wildcard pattern would.
  createServiceClient: () =>
    makeSupabase((table) => {
      if (table === "events") return { data: { starts_at: "2026-12-01T00:00:00Z", ends_at: null } };
      if (table === "event_registrations") return { data: [{ id: "r1", parent_email: "John@example.test" }] };
      return { data: [{ id: "a1", first_name: "Ann", last_name: "Doe", status: "confirmed" }] };
    }),
}));

import { findSeats } from "./actions";

const EVENT = "00000000-0000-0000-0000-000000000001";

describe("check-in by email", () => {
  it.each(["j_hn@example.test", "j%@example.test", "j*@example.test"])("shows %s nobody else's seats", async (email) => {
    expect((await findSeats(EVENT, "key", email)).ok).toBe(false);
  });

  it("finds the registrant's own seats", async () => {
    expect(await findSeats(EVENT, "key", "john@example.test")).toMatchObject({ ok: true, people: [{ id: "a1" }] });
  });
});
