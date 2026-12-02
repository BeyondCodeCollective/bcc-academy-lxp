import { beforeEach, describe, expect, it, vi } from "vitest";

// promoteWaitlist's guard: an event switched to unlimited capacity must still
// reach the database step, so its waitlisted families get offers.
const st = vi.hoisted(() => ({
  event: null as null | Record<string, unknown>,
  rpc: vi.fn(async () => ({ data: [] as unknown[], error: null })),
}));

vi.mock("@/lib/email", () => ({ sendEventSeatOfferEmail: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: st.event, error: null });
    return { from: () => q, rpc: st.rpc };
  },
}));

import { promoteWaitlist } from "./events-waitlist";

const base = { id: "evt-1", title: "Family Code Night", starts_at: "2027-01-15T23:00:00Z", timezone: "America/New_York", offer_window_hours: 48, programs: null };

beforeEach(() => {
  st.rpc.mockClear();
});

describe("promoteWaitlist", () => {
  it("offers seats on an unlimited event even with the waitlist switch off", async () => {
    st.event = { ...base, capacity: null, waitlist_enabled: false };
    await promoteWaitlist("evt-1", "https://bccacademy.io");
    expect(st.rpc).toHaveBeenCalledWith("offer_waitlist_seats", { p_event_id: "evt-1" });
  });

  it("offers seats on a capped event with the waitlist on", async () => {
    st.event = { ...base, capacity: 20, waitlist_enabled: true };
    await promoteWaitlist("evt-1", "https://bccacademy.io");
    expect(st.rpc).toHaveBeenCalledTimes(1);
  });

  it("leaves a capped event alone when its waitlist is off", async () => {
    st.event = { ...base, capacity: 20, waitlist_enabled: false };
    expect(await promoteWaitlist("evt-1", "https://bccacademy.io")).toBe(0);
    expect(st.rpc).not.toHaveBeenCalled();
  });

  it("does nothing for a missing event", async () => {
    st.event = null;
    expect(await promoteWaitlist("evt-1", "https://bccacademy.io")).toBe(0);
    expect(st.rpc).not.toHaveBeenCalled();
  });
});
