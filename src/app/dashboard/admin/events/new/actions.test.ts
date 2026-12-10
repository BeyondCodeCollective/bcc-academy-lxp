import { beforeEach, describe, expect, it, vi } from "vitest";

// updateEvent must hand any newly opened seats to the waitlist. Without this,
// raising an event's capacity left waitlisted families stuck until a cancel.
const st = vi.hoisted(() => ({
  updateResult: { data: { id: "evt-1" } as { id: string } | null, error: null as null | { code?: string } },
  afterCallbacks: [] as (() => Promise<void>)[],
  promote: vi.fn(async () => 1),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/server", () => ({ after: (cb: () => Promise<void>) => st.afterCallbacks.push(cb) }));
vi.mock("@/lib/link-origin", () => ({ getLinkOrigin: async () => "https://bccacademy.io" }));
vi.mock("@/lib/events-waitlist", () => ({ promoteWaitlist: st.promote }));
vi.mock("@/lib/programs/server", () => ({ getProgramId: async () => "prog-a" }));
vi.mock("@/app/dashboard/admin/actions-shared", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["update", "eq", "in", "select"]) q[m] = () => q;
  q.maybeSingle = async () => st.updateResult;
  return {
    requireManager: async () => ({ svc: { from: () => q } }),
    allowedProgramIdsForActor: () => null,
    resolveProgramForActor: async () => "prog-a",
  };
});

import { updateEvent, type NewEventInput } from "./actions";

const input: NewEventInput = {
  title: "Family Code Night",
  slug: "family-code-night",
  description: "",
  date: "2027-01-15",
  startTime: "18:00",
  endTime: "20:00",
  timezone: "America/New_York",
  location: "",
  joinUrl: "",
  capacity: "40",
  maxAttendees: "4",
  waitlistEnabled: true,
  showRemainingSeats: true,
  hiddenQuestions: [],
  status: "open",
  coverImageUrl: "",
  organizerName: "",
  format: "",
  categories: "",
  ageMin: "",
  ageMax: "",
};

async function runAfter() {
  for (const cb of st.afterCallbacks) await cb();
}

beforeEach(() => {
  st.updateResult = { data: { id: "evt-1" }, error: null };
  st.afterCallbacks = [];
  st.promote.mockClear();
});

describe("updateEvent", () => {
  it("offers open seats to the waitlist after a successful save", async () => {
    await expect(updateEvent("evt-1", input)).rejects.toThrow("REDIRECT:/dashboard/admin/events/evt-1");
    await runAfter();
    expect(st.promote).toHaveBeenCalledWith("evt-1", "https://bccacademy.io");
  });

  it("does not touch the waitlist when the save fails", async () => {
    st.updateResult = { data: null, error: { code: "XX000" } };
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(updateEvent("evt-1", input)).resolves.toEqual({ ok: false, error: "Could not save the event." });
    await runAfter();
    expect(st.promote).not.toHaveBeenCalled();
  });

  it("still saves when promotion throws", async () => {
    st.promote.mockRejectedValueOnce(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(updateEvent("evt-1", input)).rejects.toThrow("REDIRECT:");
    await expect(runAfter()).resolves.toBeUndefined();
    expect(err).toHaveBeenCalledWith("[updateEvent] waitlist promotion failed:", expect.any(Error));
  });
});
